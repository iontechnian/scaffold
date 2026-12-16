import { usageDTO, type UsageDTO } from "../run/run-usage.js";
import type { RunStageKind, RunStageStatus } from "./run-stage-kind.js";
import type { RunStagesTable } from "./run-stage.table.js";

/** One stage of a run, as `RunDTO.stages` lists it and stage writes answer. */
export interface RunStageDTO {
  /** `rst_...` */
  id: string;
  run_id: string;
  /** Its place in the run, from 1. */
  seq: number;
  stage: RunStageKind;
  status: RunStageStatus;
  session_id: string | null;
  model: string | null;
  summary: string | null;
  usage: UsageDTO;
  started_at: string;
  updated_at: string;
  ended_at: string | null;
}

export function runStageDTO(row: RunStagesTable): RunStageDTO {
  return {
    id: row.id,
    run_id: row.run_id,
    seq: row.seq,
    stage: row.stage,
    status: row.status,
    session_id: row.session_id,
    model: row.model,
    summary: row.summary,
    usage: usageDTO(row),
    started_at: row.started_at,
    updated_at: row.updated_at,
    ended_at: row.ended_at,
  };
}
