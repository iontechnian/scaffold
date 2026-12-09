import type { ChecksState, PullRequestState, ReviewDecision } from "../../api/github-api.types.js";
import type { PullRequestLinkSource } from "./task-pull-request.table.js";

/** A cached pull request (docs/suite/github.md §5), as the service returns it. */
export interface PullRequestDTO {
  /** `ghp_...` */
  id: string;
  /** The readable link, `github-pr://owner/repo/42`. */
  uri: string;
  /** `owner/name` on GitHub. */
  repo: string;
  number: number;
  url: string;
  title: string;
  state: PullRequestState;
  draft: boolean;
  review_decision: ReviewDecision | null;
  checks: ChecksState | null;
  head_branch: string;
  base_branch: string;
  author: string | null;
  merged_at: string | null;
  closed_at: string | null;
  /** When the PR last changed on GitHub. */
  updated_at: string;
  /** When scaffold last wrote it. */
  synced_at: string;
}

/**
 * A pull request linked to a task, as get_task's `pull_requests` lists it (github.md §5). Matches
 * Tasker's `TaskPullRequest`, which the server's composition checks.
 */
export interface TaskPullRequestView {
  uri: string;
  repo: string;
  number: number;
  url: string;
  title: string;
  state: PullRequestState;
  draft: boolean;
  review_decision: ReviewDecision | null;
  checks: ChecksState | null;
  head_branch: string;
  base_branch: string;
  author: string | null;
  merged_at: string | null;
  updated_at: string;
  linked: PullRequestLinkSource;
}

/** A task's PRs at a glance (`pr_summary` on task summaries), from the most active live one. */
export interface PrSummaryView {
  count: number;
  state: "open" | "draft" | "merged" | "closed";
  checks: ChecksState | null;
}

/** What upserting a PR from GitHub answers: the cached PR, and whether the cache or its links changed. */
export interface UpsertedPullRequest {
  pull_request: PullRequestDTO;
  changed: boolean;
}

/** What linking answers: the task's readable ref and the PR as get_task now lists it. */
export interface LinkedPullRequestDTO {
  task: string;
  pull_request: TaskPullRequestView;
}

/** What unlinking answers: the task's readable ref and the PR it no longer lists. */
export interface UnlinkedPullRequestDTO {
  task: string;
  unlinked: TaskPullRequestView;
}
