/**
 * The runner module's process setting (docs/suite/runner.md §4, decisions.md D75): whether the
 * runner merges a space's pull requests once the gates pass (on) or hands the open PR to the person
 * with the task in review (off, the default). Passed to Tasker as `TaskerNeeds.processSettings` in
 * `scaffold-server/src/modules.ts`, as GitHub's are (D67 (3)), so it resolves, shows and is set
 * (human admins only, D46 (6)) like Tasker's own. Each entry matches Tasker's
 * `ProcessSettingDefinition` structurally.
 */
export const RUNNER_MERGES_PRS = "runner_merges_prs";

export const RUNNER_PROCESS_SETTINGS = [
  {
    name: RUNNER_MERGES_PRS,
    default: false,
    description:
      "When on, a runner merges a task's pull request itself once CI is green, the review's findings are resolved and evidence is present where required, then closes the task. When off (the default), it stops there: the PR stays open for the person to merge, the task moves to review, and the runner keeps the PR mergeable while it waits.",
  },
] as const;
