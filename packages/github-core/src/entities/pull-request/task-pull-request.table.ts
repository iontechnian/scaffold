/** How a link was made: found in the PR's branch, title or body (`auto`), or by hand (`manual`). */
export type PullRequestLinkSource = "auto" | "manual";
/**
 * Why a link is no longer live: `unlinked` by hand (a tombstone sync won't re-link), or `dropped`,
 * an auto link whose ref disappeared from the PR (live again if it returns).
 */
export type PullRequestLinkRemoved = "unlinked" | "dropped";

/**
 * `github_task_pull_requests`: which tasks a pull request belongs to (docs/suite/github.md §5,
 * decisions.md D65), keyed by task and PR. Removed links are kept, not deleted, with `removed` set,
 * so the automation (GH-8) sees a removal as an event; only live links (`removed` null) are read as a
 * task's PRs.
 */
export interface GitHubTaskPullRequestsTable {
  /** Tasker's task id (`tsk_...`), from the `task://` link's stable form. */
  task_id: string;
  pull_request_id: string;
  source: PullRequestLinkSource;
  removed: PullRequestLinkRemoved | null;
  linked_by: string;
  linked_at: string;
  /** The automation state GH-8's automation last handled for this link; null until then. */
  acted_state: string | null;
}
