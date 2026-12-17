import { invalid, notFound, requireAdmin, ScaffoldError, type ActivityLogger, type ActorScope, type Clock, type IdGenerator, type LinkRegistry } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import type { RunRepository } from "../run/run.repository.js";
import type { RunnerSpaceRepository } from "../runner-space/runner-space.repository.js";
import { budgetText, microsToUsd, usdToMicros } from "./runner-budget.js";
import { runnerName } from "./runner-name.js";
import { LIST_RUNNERS_HINT, lockRunner, resolveRunner } from "./runner-ref.js";
import type { RunnerDTO } from "./runner.dto.js";
import type { RunnerRepository } from "./runner.repository.js";
import type { RegisterRunnerInput } from "./runner.shapes.js";
import type { RunnersTable } from "./runner.table.js";
import type { RunnerView } from "./runner-view.js";

/**
 * Runners (docs/suite/runner.md §7, decisions.md D74, D77): a runner registers with its agent token,
 * sends heartbeats, and is shown online or offline from the last one. Anyone signed in reads them.
 * A runner belongs to the actor that registered it: registering its name again from another actor
 * is refused, and so are another actor's heartbeats. Registering is logged (again only when its
 * version, sandbox, sandbox version or budgets changed); heartbeats are bookkeeping and write no activity (D77 (1)).
 * An admin removes a runner (RUN-15, D79), which frees its name; not while it has open runs.
 */
export class RunnerService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly rows: RunnerRepository,
    private readonly view: RunnerView,
    private readonly activity: ActivityLogger,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
    private readonly spaceRows: RunnerSpaceRepository,
    private readonly runRows: RunRepository,
    private readonly links: LinkRegistry,
  ) {}

  /** Every runner, by name. */
  async list(): Promise<RunnerDTO[]> {
    return this.view.many(this.db, await this.rows.all(this.db));
  }

  /** One runner, by name, id or `runner://` link. */
  async get(runner: string): Promise<RunnerDTO> {
    return this.view.one(this.db, await resolveRunner(this.rows, this.db, runner));
  }

  /**
   * Registers a runner, or registers it again (after a restart or an upgrade): either way its
   * heartbeat moves to now. CONFLICT when another actor registered the name.
   */
  async register(input: RegisterRunnerInput): Promise<RunnerDTO> {
    const name = runnerName(input.name);
    const sandbox = input.sandbox ?? null;
    const sandboxVersion = input.sandbox_version ?? null;
    if (sandboxVersion !== null && sandbox === null) {
      throw invalid("sandbox_version was given without a sandbox.", "Pass the sandbox definition's name as sandbox along with its version, or leave both out.");
    }
    const runBudget = usdToMicros(input.run_budget_usd);
    const taskBudget = usdToMicros(input.task_budget_usd);
    const now = this.clock.now();
    const me = this.scope.actor.id;
    return this.db.transaction().execute(async (trx) => {
      let before = await this.rows.byName(trx, name);
      if (!before) {
        const row: RunnersTable = { id: this.ids.newId("rnr"), name, version: input.version, sandbox, sandbox_version: sandboxVersion, run_budget_micros: runBudget, task_budget_micros: taskBudget, actor_id: me, registered_at: now, updated_at: now, last_heartbeat_at: now };
        if (await this.rows.insert(trx, row)) {
          await this.activity.log(trx, {
            subject: `runner://${row.id}`,
            action: "runner_registered",
            summary: `${this.scope.who} registered runner ${name} (version ${row.version}${sandbox ? `, sandbox ${sandbox}${sandboxVersion !== null ? ` version ${sandboxVersion}` : ""}` : ""}${budgetText(runBudget, taskBudget)})`,
          });
          return this.view.one(trx, row);
        }
        // Registered meanwhile (a retried request, or another actor): carry on as registering again.
        before = await this.rows.byName(trx, name);
        if (!before) throw new ScaffoldError("CONFLICT", `Runner "${name}" couldn't be registered just now.`, "Register again.");
      }
      const notMine = (actor: string) =>
        new ScaffoldError(
          "CONFLICT",
          `Runner "${name}" is registered by ${actor}, not ${me}.`,
          `Register with ${actor}'s token (each runner has its own agent token), or choose another name.`,
        );
      // Checked on the unlocked row first, so a caller with the wrong token never takes the owner's lock.
      if (before.actor_id !== me) throw notMine(before.actor_id);
      // Locked and read again, so a removal (D79) that committed meanwhile isn't updated as if it were there.
      const locked = (await this.rows.lock(trx, before.id)) ? await this.rows.byId(trx, before.id) : undefined;
      if (!locked) throw new ScaffoldError("CONFLICT", `Runner "${name}" was removed while registering it.`, "Register again: the name is free now.");
      before = locked;
      if (before.actor_id !== me) throw notMine(before.actor_id);
      const changes: Record<string, [unknown, unknown]> = {};
      if (before.version !== input.version) changes.version = [before.version, input.version];
      if (before.sandbox !== sandbox) changes.sandbox = [before.sandbox, sandbox];
      if (before.sandbox_version !== sandboxVersion) changes.sandbox_version = [before.sandbox_version, sandboxVersion];
      if (before.run_budget_micros !== runBudget) changes.run_budget_usd = [microsToUsd(before.run_budget_micros), microsToUsd(runBudget)];
      if (before.task_budget_micros !== taskBudget) changes.task_budget_usd = [microsToUsd(before.task_budget_micros), microsToUsd(taskBudget)];
      const changed = Object.keys(changes).length > 0;
      const update = { version: input.version, sandbox, sandbox_version: sandboxVersion, run_budget_micros: runBudget, task_budget_micros: taskBudget, updated_at: now };
      await this.rows.update(trx, before.id, { last_heartbeat_at: now, ...(changed ? update : {}) });
      if (changed) {
        const what = Object.entries(changes).map(([k, [from, to]]) => `${k} ${from ?? "none"} -> ${to ?? "none"}`).join(", ");
        await this.activity.log(trx, { subject: `runner://${before.id}`, action: "runner_registered", summary: `${this.scope.who} registered runner ${name} again (${what})`, changes });
      }
      return this.view.one(trx, { ...before, last_heartbeat_at: now, ...(changed ? update : {}) });
    });
  }

  /** Records that the runner is alive. Only the actor that registered it may; no activity entry (D77 (1)). */
  async heartbeat(runner: string): Promise<RunnerDTO> {
    const row = await resolveRunner(this.rows, this.db, runner);
    const now = this.clock.now();
    if (!(await this.rows.beat(this.db, row.id, this.scope.actor.id, now))) {
      // Removed meanwhile (D79): NOT_FOUND rather than blaming the caller's token.
      if (!(await this.rows.byId(this.db, row.id))) throw notFound(`Runner "${row.name}"`, `It was removed just now; register it again (POST /api/runners). ${LIST_RUNNERS_HINT}`);
      throw new ScaffoldError("FORBIDDEN", `Runner "${row.name}" is registered by ${row.actor_id}; ${this.scope.actor.id} may not send its heartbeats.`, `Send heartbeats with the token the runner registered with (${row.actor_id}'s).`);
    }
    return this.view.one(this.db, { ...row, last_heartbeat_at: now });
  }

  /**
   * Removes a runner, admin-only (decisions.md D79): its name is free again, for any actor to
   * register. Its spaces are dropped (each logged, with the space's id, as unassigning is) and the
   * removal is logged under its stable `runner://rnr_...` subject, where its history stays. Its ended
   * runs are kept and keep its id. CONFLICT while it has an open run: the runner ends those first (or an admin, `RunService.end`, D80).
   * Answers the runner as it was, linked by its id (`runner://rnr_...`), not its name.
   */
  async remove(runner: string): Promise<RunnerDTO> {
    requireAdmin(this.scope, "Removing a runner", `scaffold-admin runner remove ${runner}`);
    return this.db.transaction().execute(async (trx) => {
      // Locked as opening a run, assigning a space and registering lock it, so none of them can slip
      // in between the check and the delete.
      const row = await lockRunner(this.rows, trx, await resolveRunner(this.rows, trx, runner));
      const open = await this.runRows.openOfRunner(trx, row.id);
      if (open.length) {
        const ids = open.map((r) => `${r.id} (${r.status})`).join(", ");
        throw new ScaffoldError(
          "CONFLICT",
          `Runner "${row.name}" has ${open.length} open run${open.length === 1 ? "" : "s"}: ${ids}.`,
          `End each first, with the runner's token (${row.actor_id}'s): record the end of any running stage (PATCH /api/runs/<run>/stages/<stage>), then PATCH /api/runs/<run> with a status of parked, failed or closed (GET /api/runners/${row.name}/runs lists its open runs). If its token is lost, an admin ends them instead once it is offline: scaffold-admin run end <run> --reason "..." (POST /api/runs/<run>/end). Then remove it again.`,
        );
      }
      // Linked by its stable id: once the name is registered again, runner://<name> is another runner.
      const before = { ...(await this.view.one(trx, row)), link: `runner://${row.id}` };
      const assigned = await this.spaceRows.ofRunners(trx, [row.id]);
      const described = assigned.length ? await this.links.describe(assigned.map((a) => `space://${a.space_id}`), trx) : new Map();
      for (const a of assigned) {
        const d = described.get(`space://${a.space_id}`);
        const key = d?.exists && d.readable ? d.readable.slice("space://".length) : a.space_id;
        await this.activity.log(trx, {
          space_id: a.space_id,
          subject: `runner://${row.id}`,
          action: "runner_space_unassigned",
          summary: `${this.scope.who} unassigned ${key} from runner ${row.name} (removing the runner)`,
          changes: { runner_space: [key, null] },
        });
      }
      await this.activity.log(trx, {
        subject: `runner://${row.id}`,
        action: "runner_removed",
        summary: `${this.scope.who} removed runner ${row.name} (registered by ${row.actor_id}); its name is free again`,
        changes: { runner: [row.name, null] },
      });
      await this.spaceRows.deleteOfRunner(trx, row.id);
      await this.rows.delete(trx, row.id);
      return before;
    });
  }
}
