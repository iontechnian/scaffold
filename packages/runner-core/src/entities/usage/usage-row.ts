import type { UsageColumns } from "../run/run-usage.js";

/**
 * One stage's or decision's usage as the usage view reads it: its run, its runner, its session, and
 * when it last reported (a stage's `updated_at`, a decision's `created_at`). Each row holds its
 * session's totals so far (`run-usage.ts`).
 */
export interface UsageRow extends UsageColumns {
  /** The stage's or decision's id, which keys a row without a session. */
  id: string;
  run_id: string;
  runner_id: string;
  task_id: string;
  session_id: string | null;
  at: string;
}
