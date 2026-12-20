import { invalid, type ActorScope, type Clock, type IdGenerator } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import type { RunnerRepository } from "../runner/runner.repository.js";
import { writableRun } from "../run/run-access.js";
import type { RunActivity } from "../run/run-activity.js";
import type { RunRepository } from "../run/run.repository.js";
import { NO_USAGE, usageColumns, usageText } from "../run/run-usage.js";
import { DECISION_POINTS, DECISION_POINTS_TEXT, STOPPED_DECISION } from "./decision-points.js";
import { runDecisionDTO, type RunDecisionDTO } from "./run-decision.dto.js";
import type { RunDecisionRepository } from "./run-decision.repository.js";
import type { RecordRunDecisionInput } from "./run-decision.shapes.js";
import type { RunDecisionsTable } from "./run-decision.table.js";

/** At most this many characters of JSON payload, so one reply can't bloat the run. */
const MAX_PAYLOAD = 64_000;
const SHORT_REASON = 120;

/**
 * A run's decisions (docs/suite/runner.md §6, decisions.md D78 (5)): the runner records each reply a
 * decision agent gave (RUN-6), with its usage, on an open run of its own. Each is checked against
 * its point's decisions, written once and logged in the task's history.
 */
export class RunDecisionService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly runs: RunRepository,
    private readonly runners: RunnerRepository,
    private readonly rows: RunDecisionRepository,
    private readonly log: RunActivity,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  async record(run: string, input: RecordRunDecisionInput): Promise<RunDecisionDTO> {
    return this.db.transaction().execute(async (trx) => {
      // Who may write comes first (D78 (1)), then whether the reply is one the point accepts.
      const { run: r } = await writableRun(trx, this.scope, this.runs, this.runners, run, "Recording a decision", { open: true });
      const allowed: readonly string[] = DECISION_POINTS[input.point];
      if (!allowed.includes(input.decision) && input.decision !== STOPPED_DECISION) {
        throw invalid(`"${input.decision}" is not a decision for ${input.point}.`, `Pass one of ${allowed.join(", ")} for ${input.point} (${DECISION_POINTS_TEXT}). An invalid reply from the decision agent is recorded as park, which every point accepts; an agent the runner stopped, as ${STOPPED_DECISION}.`);
      }
      const payload = input.payload === undefined || input.payload === null ? null : JSON.stringify(input.payload);
      if (payload !== null && payload.length > MAX_PAYLOAD) throw invalid(`The payload is ${payload.length} characters of JSON; at most ${MAX_PAYLOAD} are kept.`, "Keep only what the decision needs (e.g. the tasks to create) in payload.");
      const row: RunDecisionsTable = {
        id: this.ids.newId("rdc"),
        run_id: r.id,
        point: input.point,
        decision: input.decision,
        reason: input.reason,
        payload,
        session_id: input.session_id ?? null,
        model: input.model ?? null,
        ...(input.usage ? usageColumns(input.usage) : NO_USAGE),
        created_at: this.clock.now(),
      };
      await this.rows.insert(trx, row);
      const usage = usageText(row);
      const reason = row.reason.length > SHORT_REASON ? `${row.reason.slice(0, SHORT_REASON - 3)}...` : row.reason;
      await this.log.log(trx, r, "run_decision_recorded", (label) => `recorded decision ${row.decision} on ${row.point.replace(/_/g, " ")} in ${label}${usage ? ` (${usage})` : ""}: ${reason}`, {
        decision: [null, `${row.point}: ${row.decision}`],
      });
      return runDecisionDTO(row);
    });
  }
}
