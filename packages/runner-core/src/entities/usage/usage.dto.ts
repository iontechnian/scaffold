import type { UsageDTO } from "../run/run-usage.js";

/** The windows usage is shown over: the Claude account's rolling limits are about 5 hours and a week (decisions.md D85 (5)). */
export const USAGE_WINDOWS = [
  { key: "5h", hours: 5 },
  { key: "7d", hours: 24 * 7 },
] as const;
export type UsageWindowKey = (typeof USAGE_WINDOWS)[number]["key"];

/** A window as `UsageSummaryDTO` gives it. */
export interface UsageWindowDTO {
  key: UsageWindowKey;
  hours: number;
  /** Its start, ISO-8601. */
  since: string;
}

/** An open run's spend against its runner's budgets. */
export interface OpenRunUsageDTO {
  /** `run_...` */
  run: string;
  /** `tsk_...` */
  task_id: string;
  /** What this run has cost so far, in USD (its `usage.cost_usd`). */
  run_usd: number;
  /** What the task has cost over all its runs, this one included, in USD. */
  task_usd: number;
}

/** One runner's usage and budgets. */
export interface RunnerUsageDTO {
  runner: { id: string; name: string; link: string };
  /** The budgets it reported when it registered; null for none (D85). */
  run_budget_usd: number | null;
  task_budget_usd: number | null;
  /** What its runs spent in each window. */
  usage: Record<UsageWindowKey, UsageDTO>;
  /** Its open runs, oldest first, with what each and its task has cost. */
  open_runs: OpenRunUsageDTO[];
}

/**
 * `GET /api/runner-usage` (RUN-12, runner.md §7, D85): every runner's usage over the last 5 hours
 * and 7 days and its budgets, and the total over every run (removed runners' runs included), since
 * every sandbox uses one Claude account. Shown, not enforced: nothing stops at an account-wide total.
 */
export interface UsageSummaryDTO {
  /** When it was read. */
  at: string;
  windows: UsageWindowDTO[];
  /** By name. */
  runners: RunnerUsageDTO[];
  total: Record<UsageWindowKey, UsageDTO>;
}
