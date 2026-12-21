/**
 * The decision points a runner hands to a decision agent (docs/suite/runner.md §6, RUN-6), each with
 * the replies it accepts. `park` is accepted at every point: runner.md §6 treats an invalid reply as
 * `park` and records every decision on the run, so the runner records that fallback where the agent's
 * own choices don't include it (decisions.md D78 (5)). A reply outside its point's list is refused,
 * except `STOPPED_DECISION`.
 */
export const DECISION_POINTS = {
  /** A merge conflict a rebase can't resolve. */
  merge_conflict: ["resolve", "park"],
  /** A review finding marked disputed or out of scope. */
  review_finding: ["follow_up", "defer", "dismiss", "park"],
  /** A task much bigger than described: the build agent answered blocked. */
  oversized_task: ["split", "park"],
  /**
   * A run at the retry limit with findings or checks still failing (RUN-24): park with a question,
   * split (only when the task really is too big), or hand back for one more attempt (failures that
   * aren't the task's own, such as timeouts under load).
   */
  stuck: ["park", "split", "hand_back"],
  /**
   * Two ready tasks likely to touch the same files. Decided before the second task has a run, so it is
   * recorded on the open run of the task already being built; RUN-6 may settle it otherwise.
   */
  overlapping_tasks: ["serialize", "parallel", "park"],
} as const satisfies Record<string, readonly string[]>;

/**
 * Accepted at every point but never an agent's reply: the runner records it when it stopped a
 * decision agent before it answered, so what the agent spent counts in the run's usage and budgets
 * (RUN-23, D85).
 */
export const STOPPED_DECISION = "stopped";

export type DecisionPoint = keyof typeof DECISION_POINTS;
export const DECISION_POINT_NAMES = Object.keys(DECISION_POINTS) as [DecisionPoint, ...DecisionPoint[]];

/** "merge_conflict: resolve | park; ..." for hints and descriptions. */
export const DECISION_POINTS_TEXT = Object.entries(DECISION_POINTS).map(([p, ds]) => `${p}: ${ds.join(" | ")}`).join("; ");
