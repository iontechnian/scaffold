import type { ChecksState, PullRequestState, ReviewDecision } from "../../api/github-api.types.js";

/**
 * `github_pull_requests`: one row per pull request scaffold has seen (docs/suite/github.md §5,
 * decisions.md D65), unique on `repo_id` + `number`. The body isn't kept, only the task refs found
 * in it after a keyword (`body_refs`, a JSON array of `KEY-N`, `pr-matching.ts`).
 */
export interface GitHubPullRequestsTable {
  /** `ghp_...` */
  id: string;
  /** GitHub's numeric repository id, as text (as `github_space_repos.repo_id`). */
  repo_id: string;
  owner: string;
  name: string;
  number: number;
  url: string;
  title: string;
  /** JSON array of the refs the body names after a keyword, uppercase, e.g. `["WEB-12"]`. */
  body_refs: string;
  state: PullRequestState;
  /** 0/1 */
  draft: number;
  head_branch: string;
  base_branch: string;
  author: string | null;
  review_decision: ReviewDecision | null;
  checks: ChecksState | null;
  merged_at: string | null;
  closed_at: string | null;
  /** GitHub's `updated_at`. */
  gh_updated_at: string;
  /** When scaffold last wrote the row. */
  synced_at: string;
}
