import type { RunStatus } from "./run-status.js";

/**
 * `runs`: one row per task attempt (docs/suite/runner.md §7, decisions.md D74 (2), D78). `task_id`
 * is Tasker's task id (`task://tsk_...`); `attempt` counts the task's runs, across runners, from 1.
 * Only the actor that registered `runner_id` writes it. `ended_at` is set when it reaches an ending.
 */
export interface RunsTable {
  /** `run_...` */
  id: string;
  /** `tsk_...` */
  task_id: string;
  /** `rnr_...` */
  runner_id: string;
  attempt: number;
  status: RunStatus;
  /** The pull request's URL, once the build pushed one. */
  pr: string | null;
  /** The build agent's session, which follow-ups resume. */
  build_session_id: string | null;
  opened_by: string;
  opened_at: string;
  updated_at: string;
  ended_at: string | null;
}
