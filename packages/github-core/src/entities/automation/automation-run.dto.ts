/** What one run of the PR automation did (github.md §7), for the adapter that started it. */
export interface AutomationRunDTO {
  /** Links whose new value was handled (acted on or not) and marked so. */
  handled: number;
  /** Tasks moved, e.g. `{ task: "WEB-12", to: "done" }`. */
  moved: { task: string; to: "review" | "done" }[];
  /** Comments left without a move: PRs closed without merging, moves the evidence gate refused. */
  comments: number;
  /** Tasks whose links were handled without the move the rules asked for, because Tasker refused it (e.g. the space has no review status), with Tasker's message. */
  refused: { task: string; reason: string }[];
  /** Tasks whose links stay pending for the next run, with why (a concurrent change, an error). */
  pending: { task: string; reason: string }[];
}
