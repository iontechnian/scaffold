import { invalid, notFound, ScaffoldError, type ActorScope, type Clock, type IdGenerator } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import type { RunnerRepository } from "../runner/runner.repository.js";
import { writableRun } from "../run/run-access.js";
import type { RunActivity } from "../run/run-activity.js";
import type { RunRepository } from "../run/run.repository.js";
import { NO_USAGE, sameUsage, usageColumns, usageText, type UsageColumns } from "../run/run-usage.js";
import { runStageDTO, type RunStageDTO } from "./run-stage.dto.js";
import type { RunStageRepository } from "./run-stage.repository.js";
import type { StartRunStageInput, UpdateRunStageInput } from "./run-stage.shapes.js";
import type { RunStagesTable } from "./run-stage.table.js";

const STAGE_ID = /^rst_[0-9a-z]+$/;

/**
 * A run's stages (docs/suite/runner.md §5, decisions.md D78 (4)): the runner starts each stage it
 * takes and records its usage and how it ended. One stage runs at a time, and stages are written only
 * while the run is open, by the runner's own actor. Every write is logged in the task's history with
 * a short summary ("build succeeded in run 2 of WEB-12 (12.3k tokens, $0.42)").
 */
export class RunStageService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly runs: RunRepository,
    private readonly runners: RunnerRepository,
    private readonly rows: RunStageRepository,
    private readonly log: RunActivity,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  /** Starts a stage as the run's next, `running` unless the input says it is already over. CONFLICT while another stage runs. */
  async start(run: string, input: StartRunStageInput): Promise<RunStageDTO> {
    return this.db.transaction().execute(async (trx) => {
      const { run: r } = await writableRun(trx, this.scope, this.runs, this.runners, run, "Starting a stage", { open: true });
      const now = this.clock.now(); // after the run's lock
      const running = await this.rows.running(trx, r.id);
      if (running) {
        throw new ScaffoldError(
          "CONFLICT",
          `Run ${r.id} is still in its ${running.stage} stage (${running.id}).`,
          `Record how it ended first (PATCH /api/runs/${r.id}/stages/${running.id} with status succeeded, failed or skipped), then start the next stage.`,
        );
      }
      const status = input.status ?? "running";
      const row: RunStagesTable = {
        id: this.ids.newId("rst"),
        run_id: r.id,
        seq: (await this.rows.lastSeq(trx, r.id)) + 1,
        stage: input.stage,
        status,
        session_id: input.session_id ?? null,
        model: input.model ?? null,
        summary: input.summary ?? null,
        ...(input.usage ? usageColumns(input.usage) : NO_USAGE),
        started_at: now,
        updated_at: now,
        ended_at: status === "running" ? null : now,
      };
      if (!(await this.rows.insert(trx, row))) throw new ScaffoldError("CONFLICT", `Another stage of run ${r.id} was started at the same moment.`, "Read the run (GET /api/runs/<run>) and carry on from its last stage.");
      await this.log.log(trx, r, "run_stage_started", (label) => (status === "running" ? `started ${row.stage} in ${label}` : `${row.stage} ${status} in ${label}${details(row)}`), {
        stage: [null, `${row.stage} ${status}`],
      });
      return runStageDTO(row);
    });
  }

  /** Records a stage's progress (session, model, summary, usage) or its end. An ended stage keeps its status (CONFLICT). Nothing changed logs nothing. */
  async update(run: string, stage: string, input: UpdateRunStageInput): Promise<RunStageDTO> {
    return this.db.transaction().execute(async (trx) => {
      const { run: r } = await writableRun(trx, this.scope, this.runs, this.runners, run, "Recording a stage", { open: true });
      const now = this.clock.now(); // after the run's lock
      const id = stage.trim();
      if (!STAGE_ID.test(id)) throw invalid(`"${stage}" is not a stage id.`, `Pass the stage's id (rst_...), as GET /api/runs/${r.id} lists its stages.`);
      const before = await this.rows.byId(trx, id);
      if (!before || before.run_id !== r.id) throw notFound(`Stage "${id}" of run ${r.id}`, `GET /api/runs/${r.id} lists the run's stages.`);
      const set: Partial<RunStagesTable> = {};
      const changes: Record<string, [unknown, unknown]> = {};
      if (input.status !== undefined && input.status !== before.status) {
        if (before.status !== "running") {
          throw new ScaffoldError("CONFLICT", `Stage ${id} (${before.stage}) has already ended (${before.status}).`, "Start a new stage for another try (POST /api/runs/<run>/stages).");
        }
        if (input.status === "running") throw invalid("A stage can't go back to running.", "Pass succeeded, failed or skipped.");
        set.status = input.status;
        set.ended_at = now;
        changes.status = [before.status, input.status];
      }
      for (const k of ["session_id", "model", "summary"] as const) {
        if (input[k] !== undefined && input[k] !== before[k]) {
          set[k] = input[k];
          changes[k] = [before[k], input[k]];
        }
      }
      if (input.usage) {
        const usage = usageColumns(input.usage);
        if (!sameUsage(usage, before)) {
          Object.assign(set, usage);
          changes.usage = [usageText(before) || "none", usageText(usage) || "none"];
        }
      }
      if (!Object.keys(changes).length) return runStageDTO(before);
      set.updated_at = now;
      await this.rows.update(trx, id, set);
      const after: RunStagesTable = { ...before, ...set };
      await this.log.log(trx, r, changes.status ? "run_stage_ended" : "run_stage_updated", (label) =>
        changes.status ? `${after.stage} ${after.status} in ${label}${details(after)}` : `recorded ${Object.keys(changes).map((k) => k.replace("_id", "")).join(", ")} of ${after.stage} in ${label}${details(after)}`,
      changes);
      return runStageDTO(after);
    });
  }
}

/** " (12.3k tokens, $0.42): 3 findings", or "" with nothing to add. */
function details(row: UsageColumns & { summary: string | null }): string {
  const usage = usageText(row);
  return `${usage ? ` (${usage})` : ""}${row.summary ? `: ${row.summary}` : ""}`;
}
