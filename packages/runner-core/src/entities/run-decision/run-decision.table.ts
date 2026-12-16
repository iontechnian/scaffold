import type { UsageColumns } from "../run/run-usage.js";
import type { DecisionPoint } from "./decision-points.js";

/**
 * `run_decisions`: each decision taken in a run (RUN-6, docs/suite/runner.md §6, decisions.md D78):
 * the decision point, the agent's reply (`{ decision, reason, payload }`, `payload` as JSON text) and
 * the agent's session, model and usage. Written once, never changed.
 */
export interface RunDecisionsTable extends UsageColumns {
  /** `rdc_...` */
  id: string;
  /** `run_...` */
  run_id: string;
  point: DecisionPoint;
  decision: string;
  reason: string;
  payload: string | null;
  session_id: string | null;
  model: string | null;
  created_at: string;
}
