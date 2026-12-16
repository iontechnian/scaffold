/**
 * A GitHub pull request linked to a task, as get_task shows it (docs/suite/github.md §5, decisions.md
 * D65). Pull requests belong to the GitHub module, which Tasker can't import, so Tasker declares the
 * fields it shows and GitHub's enrichers, passed in through `TaskerNeeds`, fill them (as Docs fills
 * `TaskAttachment`, D38). The server's composition checks that GitHub's views fit these types.
 */
export interface TaskPullRequest {
  /** The PR's readable link, `github-pr://owner/repo/42`. */
  uri: string;
  /** `owner/name` on GitHub. */
  repo: string;
  number: number;
  /** The PR on GitHub. */
  url: string;
  title: string;
  state: "open" | "closed" | "merged";
  draft: boolean;
  review_decision: "approved" | "changes_requested" | "review_required" | null;
  checks: "passing" | "failing" | "pending" | null;
  head_branch: string;
  base_branch: string;
  /** The author's GitHub login; null for a deleted account. */
  author: string | null;
  merged_at: string | null;
  /** When the PR last changed on GitHub. */
  updated_at: string;
  /** How it was linked: found in its branch, title or description (`auto`), or by hand (`manual`). */
  linked: "auto" | "manual";
}

/** A task's pull requests at a glance, for board badges: how many, and the most active one's state and checks. */
export interface TaskPrSummary {
  count: number;
  /** The most active PR's: `open` (ready for review), then `draft`, then `merged`, then `closed`. */
  state: "open" | "draft" | "merged" | "closed";
  checks: "passing" | "failing" | "pending" | null;
}

/** On task summaries when GitHub is loaded and the task has a linked PR; absent otherwise. */
export interface PullRequestsSummaryPart {
  pr_summary?: TaskPrSummary;
}

/** On get_task when GitHub is loaded and the task has a linked PR; absent otherwise. */
export interface PullRequestsDetailPart {
  pull_requests?: TaskPullRequest[];
}
