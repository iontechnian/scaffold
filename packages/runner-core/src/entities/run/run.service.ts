import { requireAdmin, ScaffoldError, type ActorScope, type Clock, type IdGenerator, type LinkRegistry } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import type { RunStageRepository } from "../run-stage/run-stage.repository.js";
import type { RunSpaceCheck } from "./run-space-check.js";
import type { RunnerRepository } from "../runner/runner.repository.js";
import { resolveRunner, lockRunner } from "../runner/runner-ref.js";
import { RUNNER_OFFLINE_AFTER_MS, runnerStatus } from "../runner/runner-status.js";
import { requireRunnerActor, writableRun } from "./run-access.js";
import type { RunActivity } from "./run-activity.js";
import { resolveRun } from "./run-ref.js";
import { isOpenRun, type RunStatus } from "./run-status.js";
import type { RunDTO } from "./run.dto.js";
import type { RunRepository } from "./run.repository.js";
import type { EndRunInput, ListRunsInput, OpenRunInput, UpdateRunInput } from "./run.shapes.js";
import type { RunsTable } from "./run.table.js";
import type { RunView } from "./run-view.js";
import { resolveTask } from "./task-ref.js";

/**
 * Runs (docs/suite/runner.md §5 and §7, decisions.md D74, D75, D78): one per task attempt. The
 * runner opens one for a task in one of its spaces, moves it through its statuses, and lists its
 * open runs to carry on after a restart; only the actor that registered the runner writes them, and
 * anyone signed in reads them. Every change is logged in the task's history (`RunActivity`).
 */
export class RunService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly rows: RunRepository,
    private readonly runners: RunnerRepository,
    private readonly stages: RunStageRepository,
    private readonly spaces: RunSpaceCheck,
    private readonly view: RunView,
    private readonly log: RunActivity,
    private readonly links: LinkRegistry,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  /** One run, with its stages and decisions. */
  async get(run: string): Promise<RunDTO> {
    return this.view.one(this.db, await resolveRun(this.rows, this.db, run));
  }

  /**
   * A task's runs, by attempt. A deleted task's runs stay readable by its id (`tsk_...`, or
   * `task://tsk_...`), with a null ref and title; NOT_FOUND only when no task and no runs match.
   */
  async listForTask(input: ListRunsInput): Promise<RunDTO[]> {
    let taskId: string;
    try {
      taskId = (await resolveTask(this.links, this.db, input.task)).id;
    } catch (e) {
      const id = input.task.trim().replace(/^task:\/\//i, "");
      const runs = e instanceof ScaffoldError && e.code === "NOT_FOUND" && id.startsWith("tsk_") ? await this.rows.ofTask(this.db, id) : [];
      if (!runs.length) throw e;
      return this.view.many(this.db, runs);
    }
    return this.view.many(this.db, await this.rows.ofTask(this.db, taskId));
  }

  /** A runner's open runs (`active` and `waiting`), oldest first: what it resumes after a restart. */
  async listOpen(runner: string): Promise<RunDTO[]> {
    const r = await resolveRunner(this.runners, this.db, runner);
    return this.view.many(this.db, await this.rows.openOfRunner(this.db, r.id));
  }

  /**
   * Opens a run for a task in one of the runner's spaces, as its next attempt. CONFLICT when this
   * runner already has an open run for the task (resume that one); another runner's doesn't block.
   */
  async open(runner: string, input: OpenRunInput): Promise<RunDTO> {
    return this.db.transaction().execute(async (trx) => {
      const r = await resolveRunner(this.runners, trx, runner);
      requireRunnerActor(this.scope, r, "Opening a run");
      // One open at a time per runner, so two of its requests can't both find no open run for the task;
      // runs of the same task by different runners are kept apart by the unique (task_id, attempt).
      // NOT_FOUND when it was removed meanwhile (D79).
      await lockRunner(this.runners, trx, r);
      // Read after the lock, so a run waiting on it isn't timed before one that committed first.
      const now = this.clock.now();
      const task = await resolveTask(this.links, trx, input.task);
      await this.spaces.require(trx, r, task);
      const mine = (await this.rows.ofTask(trx, task.id)).find((x) => x.runner_id === r.id && isOpenRun(x.status));
      if (mine) {
        throw new ScaffoldError(
          "CONFLICT",
          `Runner ${r.name} already has an open run for ${task.ref}: ${mine.id} (attempt ${mine.attempt}, ${mine.status}).`,
          `Carry on with ${mine.id} (GET /api/runners/${r.name}/runs lists your open runs), or end it (PATCH /api/runs/${mine.id} with a status such as failed) before opening another.`,
        );
      }
      const row: RunsTable = {
        id: this.ids.newId("run"),
        task_id: task.id,
        runner_id: r.id,
        attempt: (await this.rows.lastAttempt(trx, task.id)) + 1,
        status: "active",
        pr: input.pr ?? null,
        build_session_id: input.build_session_id ?? null,
        opened_by: this.scope.actor.id,
        opened_at: now,
        updated_at: now,
        ended_at: null,
      };
      if (!(await this.rows.insert(trx, row))) {
        throw new ScaffoldError("CONFLICT", `Another run of ${task.ref} was opened at the same moment.`, "Open the run again: it gets the next attempt number.");
      }
      await this.log.log(trx, row, "run_opened", (label) => `opened ${label} on runner ${r.name}`, { run: [null, row.id], status: [null, row.status] });
      return this.view.one(trx, row);
    });
  }

  /**
   * Changes a run's status, PR or build session. A status may move between `active` and `waiting`
   * and from either to an ending; an ended run can't change (CONFLICT), nor can a run end while one
   * of its stages is still running. Nothing changed logs nothing.
   */
  async update(run: string, input: UpdateRunInput): Promise<RunDTO> {
    return this.db.transaction().execute(async (trx) => {
      const { run: before } = await writableRun(trx, this.scope, this.rows, this.runners, run, "Changing a run");
      const now = this.clock.now(); // after the run's lock
      const set: Partial<RunsTable> = {};
      const changes: Record<string, [unknown, unknown]> = {};
      const status: RunStatus | undefined = input.status !== undefined && input.status !== before.status ? input.status : undefined;
      if (status) {
        set.status = status;
        changes.status = [before.status, status];
      }
      if (input.pr !== undefined && input.pr !== before.pr) {
        set.pr = input.pr;
        changes.pr = [before.pr, input.pr];
      }
      if (input.build_session_id !== undefined && input.build_session_id !== before.build_session_id) {
        set.build_session_id = input.build_session_id;
        changes.build_session_id = [before.build_session_id, input.build_session_id];
      }
      if (Object.keys(changes).length && !isOpenRun(before.status)) {
        throw new ScaffoldError(
          "CONFLICT",
          `Run ${before.id} has ended (${before.status}); it can't change.`,
          "An ended run never changes, its status, PR and build session included: open a new run for another attempt (POST /api/runners/<runner>/runs).",
        );
      }
      if (status && !isOpenRun(status)) {
        const running = await this.stages.running(trx, before.id);
        if (running) {
          throw new ScaffoldError("CONFLICT", `Run ${before.id} can't end while its ${running.stage} stage (${running.id}) is still running.`, `Record how that stage ended first (PATCH /api/runs/${before.id}/stages/${running.id} with a status), then end the run.`);
        }
        set.ended_at = now;
      }
      if (!Object.keys(changes).length) return this.view.one(trx, before);
      set.updated_at = now;
      await this.rows.update(trx, before.id, set);
      const after = { ...before, ...set };
      await this.log.log(trx, after, status ? "run_status_changed" : "run_updated", (label) => runSummary(label, changes, input.reason), changes);
      return this.view.one(trx, after);
    });
  }

  /**
   * An admin ends another runner's open run, for a runner that can't (its token lost or revoked), so
   * the runner can then be removed (decisions.md D80, amending D78 (1)). CONFLICT when the run has
   * ended, while its runner is online (it ends its own runs), and while one of its stages is running
   * unless `stage_status` ends that stage too. Both ends are logged in the task's history, naming the
   * runner and the reason.
   */
  async end(run: string, input: EndRunInput): Promise<RunDTO> {
    requireAdmin(this.scope, "Ending another runner's run", `scaffold-admin run end ${run} --reason "<why>"`);
    return this.db.transaction().execute(async (trx) => {
      // Locked as the runner's own writes lock it (writableRun), then read again under the lock.
      const found = await resolveRun(this.rows, trx, run);
      await this.rows.lock(trx, found.id);
      const before = await resolveRun(this.rows, trx, found.id);
      const now = this.clock.now(); // after the run's lock
      if (!isOpenRun(before.status)) {
        throw new ScaffoldError("CONFLICT", `Run ${before.id} has already ended (${before.status}).`, "An ended run never changes; nothing to end. GET /api/runners/<runner>/runs lists a runner's open runs.");
      }
      const status = input.status ?? "parked";
      if ((status === "merged" || status === "closed") && !before.pr) {
        throw new ScaffoldError("CONFLICT", `Run ${before.id} has no PR, so it can't end as ${status}.`, "End it as parked or failed instead.");
      }
      // A run's runner can't be removed while the run is open (D79), so it is still there. Its row is
      // locked (after the run's, an order nothing else takes both in), so a heartbeat landing now is
      // either seen here or waits for this end to commit.
      const row = await this.runners.byId(trx, before.runner_id);
      const runner = row ? await lockRunner(this.runners, trx, row) : undefined;
      const name = runner?.name ?? before.runner_id;
      if (runner && runnerStatus(runner.last_heartbeat_at, now) === "online") {
        throw new ScaffoldError(
          "CONFLICT",
          `Runner ${runner.name} is online (last heartbeat ${runner.last_heartbeat_at}); it ends its own runs.`,
          `Let the runner end run ${before.id} (PATCH /api/runs/${before.id} with its token, ${runner.actor_id}'s), or stop it (or revoke the token it uses: scaffold-admin token list, then scaffold-admin token revoke <tok_id>) and end the run again once it has been silent for ${RUNNER_OFFLINE_AFTER_MS / 1000} seconds.`,
        );
      }
      const running = await this.stages.running(trx, before.id);
      if (running && !input.stage_status) {
        throw new ScaffoldError(
          "CONFLICT",
          `Run ${before.id} can't end while its ${running.stage} stage (${running.id}) is still running.`,
          `End that stage with it: pass stage_status failed or skipped (scaffold-admin run end ${before.id} --stage failed ...).`,
        );
      }
      const why = `for runner ${name}: ${input.reason}`;
      if (running && input.stage_status) {
        await this.stages.update(trx, running.id, { status: input.stage_status, ended_at: now, updated_at: now });
        await this.log.log(trx, before, "run_stage_ended", (label) => `ended ${running.stage} as ${input.stage_status} in ${label} (${why})`, {
          status: [running.status, input.stage_status],
        });
      }
      const set: Partial<RunsTable> = { status, ended_at: now, updated_at: now };
      await this.rows.update(trx, before.id, set);
      const after = { ...before, ...set };
      await this.log.log(trx, after, "run_status_changed", (label) => `ended ${label} as ${status} (${why})`, { status: [before.status, status] });
      return this.view.one(trx, after);
    });
  }
}

/** "moved run 2 of WEB-12 to waiting (PR handed over)", or "updated run 2 of WEB-12 (rebased): PR https://..., build session sess-1". */
function runSummary(label: string, changes: Record<string, [unknown, unknown]>, reason: string | undefined): string {
  const head = `${changes.status ? `moved ${label} to ${changes.status[1]}` : `updated ${label}`}${reason ? ` (${reason})` : ""}`;
  const fields: string[] = [];
  if (changes.pr) fields.push(`PR ${changes.pr[1] ?? "cleared"}`);
  if (changes.build_session_id) fields.push(`build session ${changes.build_session_id[1] ?? "cleared"}`);
  return fields.length ? `${head}: ${fields.join(", ")}` : head;
}
