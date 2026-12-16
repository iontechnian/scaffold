import type { RunDecisionDTO } from "../run-decision/run-decision.dto.js";
import type { RunStageDTO } from "../run-stage/run-stage.dto.js";
import type { RunStatus } from "./run-status.js";
import type { UsageDTO } from "./run-usage.js";

/**
 * A run (docs/suite/runner.md §7): `GET /api/runs/:run`, a task's runs (`GET /api/runs?task=`, MCP
 * `list_runs`), a runner's open runs (`GET /api/runners/:runner/runs`) and what run writes answer.
 */
export interface RunDTO {
  /** `run_...` */
  id: string;
  /** Its task: `ref` and `title` are null if the task no longer exists. */
  task: { id: string; ref: string | null; title: string | null; link: string };
  runner: { id: string; name: string; link: string };
  /** The task's attempt this is, from 1. */
  attempt: number;
  status: RunStatus;
  /** True while `active` or `waiting`. */
  open: boolean;
  /** The pull request's URL, once the build pushed one. */
  pr: string | null;
  /** The build agent's session id, which follow-ups resume. */
  build_session_id: string | null;
  opened_by: string;
  opened_at: string;
  updated_at: string;
  ended_at: string | null;
  /** The sum of its stages' and decisions' usage. */
  usage: UsageDTO;
  /** In order. */
  stages: RunStageDTO[];
  /** In the order they were taken. */
  decisions: RunDecisionDTO[];
}
