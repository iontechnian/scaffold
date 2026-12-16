// An in-memory GitHubApi (docs/suite/github.md §8, decisions.md D68): repos, pull requests, a clock,
// scripted errors and rate limits. Every GitHub test uses it, so tests never reach the network.
// Build a module on it with `createGitHubModule({ api: fake.factory })`.
import { GitHubApiError, type GitHubFailure } from "../src/api/github-api-error.js";
import type { GitHubApi, GitHubApiFactory } from "../src/api/github-api.port.js";
import { invalidSince } from "../src/api/invalid-since.js";
import type { GitHubPullRequest, GitHubRepo, GitHubRepoRef, GitHubResult, GitHubViewer, PullRequestPage, RateLimit } from "../src/api/github-api.types.js";

export type FakeMethod = keyof GitHubApi;

const key = (owner: string, name: string) => `${owner}/${name}`.toLowerCase();

export class FakeGitHub implements GitHubApi {
  /** The clock pull requests are stamped with; move it with `advance`. */
  now = new Date("2026-12-01T12:00:00Z");
  /** What `viewer()` answers. */
  viewerInfo: GitHubViewer = { login: "octocat", scopes: null, token_expires_at: null };
  /** Tokens accepted; null accepts any. A client built with a refused token fails every call as `unauthorized`. */
  validTokens: Set<string> | null = null;
  /** The token the latest client was built with (set by `factory`). Calls on the fake itself use no token. */
  token: string | null = null;
  /** Pull requests per page. */
  pageSize = 50;
  /** The rate limit every result reports; null reports none. */
  rateLimit: RateLimit | null = { limit: 5000, remaining: 4999, reset_at: "2026-12-01T13:00:00.000Z", resource: "graphql" };
  /** Every call made, in order, with its arguments (pages count one call each). */
  readonly calls: { method: FakeMethod; args: unknown[] }[] = [];

  private readonly repos = new Map<string, GitHubRepo>();
  private readonly prs = new Map<string, GitHubPullRequest[]>();
  private readonly failures: { method: FakeMethod | "*"; error: GitHubApiError }[] = [];
  private nextRepoId = 1000;

  /**
   * A factory for `createGitHubModule({ api })`: a client for one token over this fake's state. Each
   * client keeps its own token, so a refused token never breaks a client built with a good one.
   */
  readonly factory: GitHubApiFactory = (token) => {
    this.token = token;
    return {
      viewer: () => this.withToken(token, () => this.viewer()),
      repo: (owner, name) => this.withToken(token, () => this.repo(owner, name)),
      // Built now, so an invalid `since` is refused before iterating, as by the real client.
      pullRequestsUpdatedSince: (repo, since) => this.pagesWithToken(token, this.pullRequestsUpdatedSince(repo, since)),
      openPullRequests: (repo) => this.pagesWithToken(token, this.openPullRequests(repo)),
      pullRequest: (repo, number) => this.withToken(token, () => this.pullRequest(repo, number)),
    };
  };

  /** The token of the client whose call is running (null: a call on the fake itself). */
  private callToken: string | null = null;

  advance(ms: number): Date {
    this.now = new Date(this.now.getTime() + ms);
    return this.now;
  }

  addRepo(fullName: string, extra: Partial<Omit<GitHubRepo, "owner" | "name">> = {}): GitHubRepo {
    const [owner, name] = fullName.split("/") as [string, string];
    const repo: GitHubRepo = {
      id: String(this.nextRepoId++),
      owner,
      name,
      default_branch: "main",
      private: true,
      url: `https://github.com/${owner}/${name}`,
      ...extra,
    };
    this.repos.set(key(owner, name), repo);
    this.prs.set(repo.id, this.prs.get(repo.id) ?? []);
    return repo;
  }

  /** Renames a repository, keeping its id and pull requests; the old name still resolves to it, as GitHub redirects it. */
  renameRepo(fullName: string, newFullName: string): GitHubRepo {
    const repo = this.findRepo(fullName);
    const [owner, name] = newFullName.split("/") as [string, string];
    Object.assign(repo, { owner, name, url: `https://github.com/${owner}/${name}` });
    this.repos.set(key(owner, name), repo);
    for (const pr of this.prs.get(repo.id)!) Object.assign(pr, { owner, name, url: `${repo.url}/pull/${pr.number}` });
    return repo;
  }

  /** Opens a pull request (number given or next), stamped `updated_at` now. */
  addPullRequest(fullName: string, pr: Partial<GitHubPullRequest> & { title: string }): GitHubPullRequest {
    const repo = this.findRepo(fullName);
    const list = this.prs.get(repo.id)!;
    const number = pr.number ?? list.reduce((n, p) => Math.max(n, p.number), 0) + 1;
    const created: GitHubPullRequest = {
      repo_id: repo.id,
      owner: repo.owner,
      name: repo.name,
      number,
      url: `${repo.url}/pull/${number}`,
      body: "",
      state: "open",
      draft: false,
      head_branch: `branch-${number}`,
      base_branch: repo.default_branch,
      author: "octocat",
      review_decision: null,
      checks: null,
      merged_at: null,
      closed_at: null,
      updated_at: this.now.toISOString(),
      ...pr,
    };
    list.push(created);
    return { ...created };
  }

  /**
   * Changes a pull request and stamps `updated_at` now. Merging sets `merged_at` and `closed_at`,
   * closing `closed_at`, and reopening clears both, as GitHub does, unless the changes give them.
   */
  updatePullRequest(fullName: string, number: number, changes: Partial<GitHubPullRequest>): GitHubPullRequest {
    const pr = this.findPr(fullName, number);
    const at = this.now.toISOString();
    Object.assign(pr, changes, { updated_at: changes.updated_at ?? at });
    if (changes.state === "merged") Object.assign(pr, { merged_at: changes.merged_at ?? at, closed_at: changes.closed_at ?? at });
    if (changes.state === "closed") pr.closed_at = changes.closed_at ?? at;
    if (changes.state === "open") Object.assign(pr, { merged_at: changes.merged_at ?? null, closed_at: changes.closed_at ?? null });
    return { ...pr };
  }

  /** Makes the next call of `method` (or of any method, `"*"`) fail; scripted failures are used in order. */
  failNext(method: FakeMethod | "*", reason: GitHubFailure, message = `scripted ${reason}`, retryAt: string | null = null): void {
    this.failures.push({ method, error: new GitHubApiError(reason, message, null, retryAt, this.rateLimit) });
  }

  /**
   * Makes the next call fail as rate limited until `until` (ISO), its error reporting nothing
   * remaining. Only that error does: `rateLimit` is left as it is, so later results report it.
   */
  rateLimitNext(method: FakeMethod | "*", until: string): void {
    const spent: RateLimit = { limit: 5000, remaining: 0, reset_at: until, resource: "graphql" };
    this.failures.push({ method, error: new GitHubApiError("rate_limited", "API rate limit exceeded", null, until, spent) });
  }

  async viewer(): Promise<GitHubResult<GitHubViewer>> {
    this.enter("viewer", []);
    return this.result({ ...this.viewerInfo, scopes: this.viewerInfo.scopes && [...this.viewerInfo.scopes] });
  }

  async repo(owner: string, name: string): Promise<GitHubResult<GitHubRepo>> {
    this.enter("repo", [owner, name]);
    return this.result({ ...this.findRepo(`${owner}/${name}`) });
  }

  pullRequestsUpdatedSince(repo: GitHubRepoRef, since: string): AsyncIterable<PullRequestPage> {
    const cutoff = Date.parse(since);
    // As the real client: refused before iterating.
    if (Number.isNaN(cutoff)) throw invalidSince(since);
    return this.pages("pullRequestsUpdatedSince", [repo, since], repo, (pr) => Date.parse(pr.updated_at) >= cutoff, true);
  }

  openPullRequests(repo: GitHubRepoRef): AsyncIterable<PullRequestPage> {
    return this.pages("openPullRequests", [repo], repo, (pr) => pr.state === "open", false);
  }

  async pullRequest(repo: GitHubRepoRef, number: number): Promise<GitHubResult<GitHubPullRequest>> {
    this.enter("pullRequest", [repo, number]);
    return this.result({ ...this.findPr(`${repo.owner}/${repo.name}`, number) });
  }

  private async *pages(method: FakeMethod, args: unknown[], repo: GitHubRepoRef, keep: (pr: GitHubPullRequest) => boolean, stopAtFirstMiss: boolean): AsyncGenerator<PullRequestPage> {
    let offset = 0;
    for (;;) {
      this.enter(method, args);
      const found = this.findRepo(`${repo.owner}/${repo.name}`);
      const all = [...this.prs.get(found.id)!]
        .filter((pr) => stopAtFirstMiss || keep(pr))
        .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at) || b.number - a.number);
      const page = all.slice(offset, offset + this.pageSize);
      const kept = stopAtFirstMiss ? page.filter(keep) : page;
      const hasNext = kept.length === page.length && offset + this.pageSize < all.length;
      yield { pull_requests: kept.map((pr) => ({ ...pr })), rate_limit: this.rateLimit && { ...this.rateLimit }, has_next: hasNext };
      offset += this.pageSize;
      if (!hasNext) return;
    }
  }

  private enter(method: FakeMethod, args: unknown[]): void {
    this.calls.push({ method, args });
    if (this.validTokens && this.callToken !== null && !this.validTokens.has(this.callToken)) throw new GitHubApiError("unauthorized", "GitHub refused the token (401: Bad credentials).", 401);
    const i = this.failures.findIndex((f) => f.method === method || f.method === "*");
    if (i >= 0) throw this.failures.splice(i, 1)[0]!.error;
  }

  private async withToken<T>(token: string, call: () => Promise<T>): Promise<T> {
    this.callToken = token;
    try {
      return await call();
    } finally {
      this.callToken = null;
    }
  }

  private async *pagesWithToken(token: string, pages: AsyncIterable<PullRequestPage>): AsyncGenerator<PullRequestPage> {
    const it = pages[Symbol.asyncIterator]();
    for (;;) {
      const next = await this.withToken(token, () => it.next());
      if (next.done) return;
      yield next.value;
    }
  }

  private result<T>(data: T): GitHubResult<T> {
    return { data, rate_limit: this.rateLimit && { ...this.rateLimit } };
  }

  private findRepo(fullName: string): GitHubRepo {
    const [owner, name] = fullName.split("/") as [string, string];
    const repo = this.repos.get(key(owner, name));
    if (!repo) throw new GitHubApiError("not_found", `GitHub refused reading repository ${fullName} (404: Not Found).`, 404);
    return repo;
  }

  private findPr(fullName: string, number: number): GitHubPullRequest {
    const pr = this.prs.get(this.findRepo(fullName).id)!.find((p) => p.number === number);
    if (!pr) throw new GitHubApiError("not_found", `GitHub found nothing reading pull request ${fullName}#${number}.`);
    return pr;
  }
}
