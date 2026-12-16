/**
 * What the `GitHubApi` port returns (docs/suite/github.md §8, decisions.md D68). Field names are
 * snake_case like the module's tables and DTOs, so a pull request maps onto its cached row as it is.
 * Times are ISO-8601 text.
 */

/** A repository as `owner/name`: how callers name one. */
export interface GitHubRepoRef {
  owner: string;
  name: string;
}

/** The rate limit GitHub reported on a response (REST's `x-ratelimit-*` headers, or GraphQL's `rateLimit`). */
export interface RateLimit {
  /** Points or requests per window. */
  limit: number | null;
  /** What is left in the current window. */
  remaining: number | null;
  /** When the window resets. */
  reset_at: string | null;
  /** GitHub's bucket: `core` for REST, `graphql` for GraphQL. */
  resource: string | null;
}

/**
 * An error GitHub returned beside data (GraphQL's partial result): a field the token may not read
 * comes back null, such as a pull request's checks without the Commit statuses permission. `path`
 * names the field (`repository.pullRequests.nodes.0.commits`), so a caller can tell a null that
 * GitHub withheld from one that is really empty.
 */
export interface GitHubPartialError {
  /** GraphQL's error type (`FORBIDDEN`, `INSUFFICIENT_SCOPES`, ...). */
  type: string;
  /** The field the error is about, dot-separated; null when GitHub named none. */
  path: string | null;
  /** GitHub's message, shortened and without the token. */
  message: string;
}

/** One call's result, with the rate limit that call observed (null when GitHub sent none). */
export interface GitHubResult<T> {
  data: T;
  rate_limit: RateLimit | null;
  /** Errors GitHub returned beside the data: fields in `data` it left null. Absent when there were none. */
  partial?: GitHubPartialError[];
}

/** The token's user (`GET /user`). */
export interface GitHubViewer {
  login: string;
  /** A classic token's scopes (`X-OAuth-Scopes`); null for a fine-grained token, which reports none. */
  scopes: string[] | null;
  /** From `GitHub-Authentication-Token-Expiration`, when the token expires. */
  token_expires_at: string | null;
}

/** A repository (`GET /repos/{owner}/{name}`). `id` is GitHub's numeric id as text, stable across renames. */
export interface GitHubRepo {
  id: string;
  owner: string;
  name: string;
  default_branch: string;
  private: boolean;
  url: string;
}

export type PullRequestState = "open" | "closed" | "merged";
/** GitHub's `reviewDecision`, lowercased. */
export type ReviewDecision = "approved" | "changes_requested" | "review_required";
/** The head commit's combined status and check runs (`statusCheckRollup`). */
export type ChecksState = "passing" | "failing" | "pending";

/** A pull request with every field the module caches (github.md §5). */
export interface GitHubPullRequest {
  /** The repository's numeric id, as text (as `GitHubRepo.id`). */
  repo_id: string;
  owner: string;
  name: string;
  number: number;
  url: string;
  title: string;
  /** The body as GitHub has it; the cache keeps only the task refs found in it. */
  body: string;
  state: PullRequestState;
  draft: boolean;
  head_branch: string;
  base_branch: string;
  /** The author's login; null for a deleted account. */
  author: string | null;
  review_decision: ReviewDecision | null;
  checks: ChecksState | null;
  merged_at: string | null;
  closed_at: string | null;
  updated_at: string;
}

/** One page of pull requests, newest `updated_at` first. */
export interface PullRequestPage {
  pull_requests: GitHubPullRequest[];
  rate_limit: RateLimit | null;
  /**
   * Whether asking for the next page would call GitHub again: false on the last page (or the page
   * that reached the `since` cutoff). Sync stops below the rate-limit reserve only when more follow.
   */
  has_next: boolean;
  /** Errors GitHub returned beside this page: fields of its pull requests it left null. Absent when there were none. */
  partial?: GitHubPartialError[];
}
