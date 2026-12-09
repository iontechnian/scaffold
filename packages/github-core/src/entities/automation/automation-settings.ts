/**
 * GitHub's process settings (docs/suite/github.md §7, decisions.md D67), both off by default.
 * Passed to Tasker as `TaskerNeeds.processSettings` in `scaffold-server/src/modules.ts`, so they
 * resolve, show and are set (human admins only, D46 (6)) like Tasker's own. Each entry matches
 * Tasker's `ProcessSettingDefinition` structurally.
 */
export const PR_OPENED_MOVES_TO_REVIEW = "pr_opened_moves_to_review";
export const PR_MERGED_MOVES_TO_DONE = "pr_merged_moves_to_done";

export const GITHUB_PROCESS_SETTINGS = [
  {
    name: PR_OPENED_MOVES_TO_REVIEW,
    default: false,
    description:
      "When a pull request linked to a task is open and not a draft, the GitHub persona moves the task from backlog, todo or in progress to the space's first review status (under the evidence gate, which GitHub doesn't override).",
  },
  {
    name: PR_MERGED_MOVES_TO_DONE,
    default: false,
    description:
      "When every pull request still linked to a task is merged or closed and at least one merged, the GitHub persona moves the task to the space's first done status; a pull request closed without merging also leaves a comment.",
  },
] as const;
