/** A review's effort level, or `auto` for D76 (3)'s choice (medium, high for storage, migrations, auth or permissions). */
export const REVIEW_EFFORTS = ["auto", "low", "medium", "high"] as const;
export type ReviewEffort = (typeof REVIEW_EFFORTS)[number];

/**
 * The runner settings a sandbox definition holds (runner.md §2, decisions.md D76 (6), D83): how many
 * tasks at once, the agents' models, the review effort, the retry limit and the budgets per run and
 * per task (RUN-12, decisions.md D85).
 */
export interface SandboxSettings {
  /** Tasks the runner works at once (D76 (1)). */
  concurrency: number;
  /** Build and follow-up agents' model. */
  build_model: string;
  /** Review agents' model. */
  review_model: string;
  /** Decision agents' model (RUN-6). */
  decision_model: string;
  review_effort: ReviewEffort;
  /** Follow-up builds for findings or failing checks before the task is parked (D76 (4)). */
  retry_limit: number;
  /** The most a run (one attempt) may cost, in USD, before the task is parked; null for no budget (D85). */
  run_budget_usd: number | null;
  /** The most a task may cost over all its runs, in USD, before it is parked; null for no budget (D85). */
  task_budget_usd: number | null;
}

/** D76's defaults: what a setting the definition leaves unset reads as. */
export const SANDBOX_SETTING_DEFAULTS: SandboxSettings = {
  concurrency: 1,
  build_model: "opus",
  review_model: "opus",
  decision_model: "sonnet",
  review_effort: "auto",
  retry_limit: 2,
  run_budget_usd: null,
  task_budget_usd: null,
};

/** Every setting: the ones set, the rest from the defaults. */
export const effectiveSettings = (set: Partial<SandboxSettings>): SandboxSettings => ({ ...SANDBOX_SETTING_DEFAULTS, ...set });
