import { parseJson } from "@scaffold/platform-core";
import { usageDTO, type UsageDTO } from "../run/run-usage.js";
import type { DecisionPoint } from "./decision-points.js";
import type { RunDecisionsTable } from "./run-decision.table.js";

/** One decision of a run, as `RunDTO.decisions` lists it and recording one answers. */
export interface RunDecisionDTO {
  /** `rdc_...` */
  id: string;
  run_id: string;
  point: DecisionPoint;
  decision: string;
  reason: string;
  /** What the decision needs (the tasks to create for `split`, the new task for `defer`); null when none. */
  payload: unknown;
  session_id: string | null;
  model: string | null;
  usage: UsageDTO;
  created_at: string;
}

export function runDecisionDTO(row: RunDecisionsTable): RunDecisionDTO {
  return {
    id: row.id,
    run_id: row.run_id,
    point: row.point,
    decision: row.decision,
    reason: row.reason,
    payload: parseJson<unknown>(row.payload),
    session_id: row.session_id,
    model: row.model,
    usage: usageDTO(row),
    created_at: row.created_at,
  };
}
