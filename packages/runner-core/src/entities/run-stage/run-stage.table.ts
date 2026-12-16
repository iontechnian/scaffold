import type { UsageColumns } from "../run/run-usage.js";
import type { RunStageKind, RunStageStatus } from "./run-stage-kind.js";

/**
 * `run_stages`: each stage a run went through, in order (`seq` from 1 within the run), with the agent
 * session that did it (none for the scripts' stages), its model and its usage (decisions.md D78).
 */
export interface RunStagesTable extends UsageColumns {
  /** `rst_...` */
  id: string;
  /** `run_...` */
  run_id: string;
  seq: number;
  stage: RunStageKind;
  status: RunStageStatus;
  session_id: string | null;
  model: string | null;
  /** A short note on how it went (e.g. "CI red: 2 failing tests", "3 findings"). */
  summary: string | null;
  started_at: string;
  updated_at: string;
  /** Set when its status leaves `running`. */
  ended_at: string | null;
}
