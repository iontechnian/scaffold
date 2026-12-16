/**
 * The decision points a runner hands to a decision agent (docs/suite/runner.md §6, RUN-6), each with
 * the replies it accepts. A reply outside its point's list is refused here; the runner treats an
 * invalid reply as `park` before it records anything.
 */
export const DECISION_POINTS = {
  /** A merge conflict a rebase can't resolve. */
  merge_conflict: ["resolve", "park"],
  /** A review finding marked disputed or out of scope. */
  review_finding: ["follow_up", "defer", "dismiss"],
  /** A task much bigger than described, or a build stuck after N tries. */
  oversized_task: ["split", "park"],
  /** Two ready tasks likely to touch the same files. */
  overlapping_tasks: ["serialize", "parallel"],
} as const satisfies Record<string, readonly string[]>;

export type DecisionPoint = keyof typeof DECISION_POINTS;
export const DECISION_POINT_NAMES = Object.keys(DECISION_POINTS) as [DecisionPoint, ...DecisionPoint[]];

/** "merge_conflict: resolve | park; ..." for hints and descriptions. */
export const DECISION_POINTS_TEXT = Object.entries(DECISION_POINTS).map(([p, ds]) => `${p}: ${ds.join(" | ")}`).join("; ");
