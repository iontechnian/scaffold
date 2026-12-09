import type { GitHubPullRequest, GitHubRepo, GitHubRepoRef, GitHubResult, GitHubViewer, PullRequestPage } from "./github-api.types.js";

/**
 * What the GitHub module needs from GitHub and nothing more (docs/suite/github.md §8, decisions.md
 * D68). One instance per token; `FetchGitHubApi` is the real one, `test/fake-github.ts` the
 * in-memory one every test uses. Every result carries the rate limit its call observed, so sync can
 * back off before the budget runs out.
 *
 * Failures are `GitHubApiError`s (`github-api-error.ts`): a `ScaffoldError` with the failure's
 * `reason` and, for a rate limit, when to retry. No error carries the token or request headers.
 */
export interface GitHubApi {
  /** The token's user, with its scopes and expiry: what connecting verifies (github.md §3). */
  viewer(): Promise<GitHubResult<GitHubViewer>>;
  /** One repository, by `owner/name` (renamed repos are followed): what setting a space's repo checks (§4). */
  repo(owner: string, name: string): Promise<GitHubResult<GitHubRepo>>;
  /**
   * The repository's pull requests updated at or after `since` (ISO), newest first, one page per
   * iteration. Stops after the page that reaches a pull request updated before `since`, so a caller
   * that stops early (rate limit, shutdown) only fetched what it read. Incremental sync (§6).
   */
  pullRequestsUpdatedSince(repo: GitHubRepoRef, since: string): AsyncIterable<PullRequestPage>;
  /** Every open pull request of the repository, newest first, one page per iteration: a repo's first sync (§6). */
  openPullRequests(repo: GitHubRepoRef): AsyncIterable<PullRequestPage>;
  /** One pull request by number: linking by hand fetches it once (§5). */
  pullRequest(repo: GitHubRepoRef, number: number): Promise<GitHubResult<GitHubPullRequest>>;
}

/** Builds the client for a token. The module calls it with the connection's decrypted token (GH-3). */
export type GitHubApiFactory = (token: string) => GitHubApi;
