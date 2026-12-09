import { GitHubApiError, type GitHubFailure } from "./github-api-error.js";
import type { GitHubApi } from "./github-api.port.js";
import type { GitHubPullRequest, GitHubRepo, GitHubRepoRef, GitHubResult, GitHubViewer, PullRequestPage, RateLimit } from "./github-api.types.js";
import { normalizePullRequest, PULL_REQUEST_FIELDS, type GraphQlPullRequest } from "./pr-normalize.js";

export const GITHUB_API_URL = "https://api.github.com";
/** The REST API version every request asks for. */
export const GITHUB_API_VERSION = "2022-11-28";
const DEFAULT_PAGE_SIZE = 50;
/** How long one call (request and body) may take before it fails as `unavailable`. */
const DEFAULT_TIMEOUT_MS = 30_000;
/** How long to wait on a secondary rate limit that names no time (GitHub's advice: at least a minute). */
const SECONDARY_LIMIT_WAIT_MS = 60_000;
/** GitHub's own messages are quoted in errors up to this length. */
const MAX_MESSAGE = 200;

export interface FetchGitHubApiOptions {
  token: string;
  /** The REST API's base URL: `https://api.github.com`, or a GitHub Enterprise Server's `https://host/api/v3`. */
  baseUrl?: string;
  /** The GraphQL endpoint; by default `<baseUrl>/graphql`, or `https://host/api/graphql` for a `.../api/v3` base. */
  graphqlUrl?: string;
  /** Pull requests per GraphQL page (at most 100). */
  pageSize?: number;
  /** How long one call may take, in milliseconds (default 30 s); a call that takes longer fails as `unavailable`. */
  timeoutMs?: number;
  /** For tests: a stubbed `fetch`. */
  fetch?: typeof fetch;
  /** For tests: the time `retry-after` counts from. */
  now?: () => Date;
}

interface ParsedResponse {
  status: number;
  headers: Headers;
  body: unknown;
}

interface PullRequestConnection {
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
  nodes: (GraphQlPullRequest | null)[];
}

interface GraphQlError {
  type?: string;
  message?: string;
}

interface GraphQlRateLimit {
  limit: number;
  remaining: number;
  resetAt: string;
}

/**
 * The `GitHubApi` port over plain `fetch` (docs/suite/github.md §8, decisions.md D68): REST for the
 * viewer and a repository, GraphQL for pull requests, since only GraphQL gives the review decision
 * and the combined checks of many pull requests in one query. No Octokit: pagination and rate-limit
 * handling stay ours. Every result carries the rate limit read from the response (GraphQL's
 * `rateLimit` when the query asked for it, else the `x-ratelimit-*` headers).
 *
 * The token goes only into the `Authorization` header. Errors quote GitHub's message, never a
 * header, and any text that would contain the token is redacted anyway.
 */
export class FetchGitHubApi implements GitHubApi {
  private readonly token: string;
  private readonly baseUrl: string;
  private readonly graphqlUrl: string;
  private readonly pageSize: number;
  private readonly timeoutMs: number;
  private readonly fetch: typeof fetch;
  private readonly now: () => Date;

  constructor(options: FetchGitHubApiOptions) {
    this.token = options.token;
    this.baseUrl = (options.baseUrl ?? GITHUB_API_URL).replace(/\/+$/, "");
    this.graphqlUrl = options.graphqlUrl ?? graphqlUrlFor(this.baseUrl);
    const size = Math.trunc(options.pageSize ?? DEFAULT_PAGE_SIZE);
    this.pageSize = Number.isFinite(size) ? Math.min(Math.max(size, 1), 100) : DEFAULT_PAGE_SIZE;
    this.timeoutMs = options.timeoutMs !== undefined && options.timeoutMs > 0 ? options.timeoutMs : DEFAULT_TIMEOUT_MS;
    this.fetch = options.fetch ?? globalThis.fetch;
    this.now = options.now ?? (() => new Date());
  }

  async viewer(): Promise<GitHubResult<GitHubViewer>> {
    const res = await this.rest("/user", "reading the token's user");
    const body = res.body as { login: string };
    const scopes = res.headers.get("x-oauth-scopes");
    return {
      data: {
        login: body.login,
        scopes: scopes === null ? null : scopes.split(",").map((s) => s.trim()).filter((s) => s !== ""),
        token_expires_at: parseExpiry(res.headers.get("github-authentication-token-expiration")),
      },
      rate_limit: rateLimitFromHeaders(res.headers),
    };
  }

  async repo(owner: string, name: string): Promise<GitHubResult<GitHubRepo>> {
    const res = await this.rest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`, `reading repository ${owner}/${name}`);
    const body = res.body as { id: number; name: string; owner: { login: string }; default_branch: string; private: boolean; html_url: string };
    return {
      data: { id: String(body.id), owner: body.owner.login, name: body.name, default_branch: body.default_branch, private: body.private, url: body.html_url },
      rate_limit: rateLimitFromHeaders(res.headers),
    };
  }

  pullRequestsUpdatedSince(repo: GitHubRepoRef, since: string): AsyncIterable<PullRequestPage> {
    const cutoff = Date.parse(since);
    if (Number.isNaN(cutoff)) throw new GitHubApiError("invalid", `"${since}" is not an ISO-8601 time.`);
    return this.pages(repo, null, cutoff);
  }

  openPullRequests(repo: GitHubRepoRef): AsyncIterable<PullRequestPage> {
    return this.pages(repo, "OPEN", null);
  }

  async pullRequest(repo: GitHubRepoRef, number: number): Promise<GitHubResult<GitHubPullRequest>> {
    const what = `reading pull request ${repo.owner}/${repo.name}#${number}`;
    const query = `query($owner: String!, $name: String!, $number: Int!) {
  rateLimit { limit remaining resetAt }
  repository(owner: $owner, name: $name) { pullRequest(number: $number) { ${PULL_REQUEST_FIELDS} } }
}`;
    const { data, rate_limit, errors } = await this.graphql<{ repository: { pullRequest: GraphQlPullRequest | null } | null }>(query, { owner: repo.owner, name: repo.name, number }, what);
    const pr = data.repository?.pullRequest;
    if (!pr) throw this.notFound(what, errors, rate_limit);
    return { data: normalizePullRequest(pr), rate_limit };
  }

  /** Pages of pull requests by `updated_at`, newest first; with `cutoff`, only those updated at or after it, stopping at the first older one. */
  private async *pages(repo: GitHubRepoRef, states: "OPEN" | null, cutoff: number | null): AsyncGenerator<PullRequestPage> {
    const what = `listing pull requests of ${repo.owner}/${repo.name}`;
    const query = `query($owner: String!, $name: String!, $first: Int!, $after: String) {
  rateLimit { limit remaining resetAt }
  repository(owner: $owner, name: $name) {
    pullRequests(first: $first, after: $after${states ? `, states: [${states}]` : ""}, orderBy: { field: UPDATED_AT, direction: DESC }) {
      pageInfo { hasNextPage endCursor }
      nodes { ${PULL_REQUEST_FIELDS} }
    }
  }
}`;
    let after: string | null = null;
    for (;;) {
      const variables: Record<string, unknown> = { owner: repo.owner, name: repo.name, first: this.pageSize, after };
      const { data, rate_limit, errors } = await this.graphql<{ repository: { pullRequests: PullRequestConnection } | null }>(query, variables, what);
      const connection = data.repository?.pullRequests;
      if (!connection) throw this.notFound(what, errors, rate_limit);
      const all = connection.nodes.filter((n): n is GraphQlPullRequest => n !== null).map(normalizePullRequest);
      const kept = cutoff === null ? all : all.filter((pr) => Date.parse(pr.updated_at) >= cutoff);
      yield { pull_requests: kept, rate_limit };
      if (kept.length < all.length || !connection.pageInfo.hasNextPage || !connection.pageInfo.endCursor) return;
      after = connection.pageInfo.endCursor;
    }
  }

  private async rest(path: string, what: string): Promise<ParsedResponse> {
    return this.send(`${this.baseUrl}${path}`, { method: "GET" }, what);
  }

  /**
   * One GraphQL query. Errors fail the call when GitHub sent no data, or when one is a rate limit;
   * otherwise they are partial (a field the token can't read comes back null, such as the checks
   * without the Commit statuses permission) and the data is returned with them, for the caller to
   * judge what is missing. An error without a type (a timeout inside GitHub) counts as `unavailable`.
   */
  private async graphql<T>(query: string, variables: Record<string, unknown>, what: string): Promise<GitHubResult<T> & { errors: GraphQlError[] }> {
    const res = await this.send(this.graphqlUrl, { method: "POST", body: JSON.stringify({ query, variables }) }, what);
    const body = res.body as { data?: (T & { rateLimit?: GraphQlRateLimit | null }) | null; errors?: GraphQlError[] };
    const rateLimit = graphqlRateLimit(body.data?.rateLimit) ?? rateLimitFromHeaders(res.headers);
    const errors = body.errors ?? [];
    const limited = errors.find((e) => e.type === "RATE_LIMITED");
    const error = limited ?? (body.data ? undefined : errors[0]);
    if (error) {
      const reason = GRAPHQL_REASONS[error.type ?? ""] ?? (error.type ? "invalid" : "unavailable");
      const retryAt = reason === "rate_limited" ? rateLimit?.reset_at ?? new Date(this.now().getTime() + SECONDARY_LIMIT_WAIT_MS).toISOString() : null;
      throw new GitHubApiError(reason, `GitHub refused ${what}: ${this.quote(error.message)}`, null, retryAt, rateLimit);
    }
    if (!body.data) throw new GitHubApiError("unavailable", `GitHub sent no data ${what}.`, res.status, null, rateLimit);
    return { data: body.data, rate_limit: rateLimit, errors };
  }

  /** A repository or pull request GraphQL returned as null: `not_found`, or the error GitHub gave for it. */
  private notFound(what: string, errors: GraphQlError[], rateLimit: RateLimit | null): GitHubApiError {
    const error = errors.find((e) => e.type === "NOT_FOUND") ?? errors[0];
    if (!error) return new GitHubApiError("not_found", `GitHub found nothing ${what}.`, null, null, rateLimit);
    const reason = GRAPHQL_REASONS[error.type ?? ""] ?? (error.type ? "invalid" : "unavailable");
    return new GitHubApiError(reason, `GitHub refused ${what}: ${this.quote(error.message)}`, null, null, rateLimit);
  }

  private async send(url: string, init: { method: string; body?: string }, what: string): Promise<ParsedResponse> {
    let res: Response;
    let text: string;
    // One deadline for the request and its body, so a stalled connection can't hold a sync forever.
    const signal = AbortSignal.timeout(this.timeoutMs);
    try {
      res = await this.fetch(url, {
        ...init,
        signal,
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${this.token}`,
          "X-GitHub-Api-Version": GITHUB_API_VERSION,
          "User-Agent": "scaffold",
          ...(init.body ? { "Content-Type": "application/json" } : {}),
        },
      });
      text = await res.text();
    } catch (err) {
      const reason = signal.aborted ? `no answer within ${this.timeoutMs / 1000} s` : this.quote((err as Error)?.message);
      throw new GitHubApiError("unavailable", `Could not reach GitHub ${what}: ${reason}`);
    }
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    if (!res.ok) throw this.failure(res, body, what);
    // A proxy's HTML page or an empty answer isn't GitHub's.
    if (body === null || typeof body !== "object") throw new GitHubApiError("unavailable", `GitHub sent no JSON ${what} (${res.status}).`, res.status, null, rateLimitFromHeaders(res.headers));
    return { status: res.status, headers: res.headers, body };
  }

  /** Maps a non-2xx response to a `GitHubApiError` (see `GitHubFailure`). */
  private failure(res: Response, body: unknown, what: string): GitHubApiError {
    const rateLimit = rateLimitFromHeaders(res.headers);
    const ghMessage = (body as { message?: unknown } | null)?.message;
    const message = `GitHub refused ${what} (${res.status}${typeof ghMessage === "string" ? `: ${this.quote(ghMessage)}` : ""}).`;
    const retryAfter = Number(res.headers.get("retry-after"));
    const limited =
      res.status === 429 ||
      (res.status === 403 && (res.headers.has("retry-after") || rateLimit?.remaining === 0 || /rate limit/i.test(typeof ghMessage === "string" ? ghMessage : "")));
    if (limited) {
      const now = this.now().getTime();
      const retryAt =
        res.headers.has("retry-after") && Number.isFinite(retryAfter)
          ? new Date(now + retryAfter * 1000).toISOString()
          : rateLimit?.remaining === 0 && rateLimit.reset_at
            ? rateLimit.reset_at
            : new Date(now + SECONDARY_LIMIT_WAIT_MS).toISOString();
      return new GitHubApiError("rate_limited", message, res.status, retryAt, rateLimit);
    }
    const reason: GitHubFailure =
      res.status === 401 ? "unauthorized" : res.status === 403 ? "forbidden" : res.status === 404 ? "not_found" : res.status >= 500 ? "unavailable" : "invalid";
    return new GitHubApiError(reason, message, res.status, null, rateLimit);
  }

  /** GitHub's text for an error message: shortened, and never with the token in it. */
  private quote(text: unknown): string {
    let s = typeof text === "string" ? text : "unknown error";
    if (this.token) s = s.split(this.token).join("[token]");
    return s.length > MAX_MESSAGE ? `${s.slice(0, MAX_MESSAGE)}...` : s;
  }
}

const GRAPHQL_REASONS: Record<string, GitHubFailure> = {
  NOT_FOUND: "not_found",
  RATE_LIMITED: "rate_limited",
  FORBIDDEN: "forbidden",
  INSUFFICIENT_SCOPES: "forbidden",
};

function graphqlUrlFor(baseUrl: string): string {
  return /\/api\/v3$/.test(baseUrl) ? baseUrl.replace(/\/api\/v3$/, "/api/graphql") : `${baseUrl}/graphql`;
}

/** REST's `x-ratelimit-*` headers; null when the response has none. */
export function rateLimitFromHeaders(headers: Headers): RateLimit | null {
  const remaining = headers.get("x-ratelimit-remaining");
  if (remaining === null) return null;
  const num = (v: string | null) => (v === null || v.trim() === "" || Number.isNaN(Number(v)) ? null : Number(v));
  const reset = num(headers.get("x-ratelimit-reset"));
  return {
    limit: num(headers.get("x-ratelimit-limit")),
    remaining: num(remaining),
    reset_at: reset === null ? null : new Date(reset * 1000).toISOString(),
    resource: headers.get("x-ratelimit-resource"),
  };
}

function graphqlRateLimit(r: GraphQlRateLimit | null | undefined): RateLimit | null {
  if (!r) return null;
  return { limit: r.limit, remaining: r.remaining, reset_at: new Date(r.resetAt).toISOString(), resource: "graphql" };
}

/** `GitHub-Authentication-Token-Expiration` ("2026-12-31 00:00:00 UTC", or with an offset) to ISO; null when absent or unreadable. */
export function parseExpiry(value: string | null): string | null {
  if (!value) return null;
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})\s*(UTC|Z|[+-]\d{2}:?\d{2})?$/.exec(value.trim());
  if (!m) return null;
  const zone = !m[3] || m[3] === "UTC" || m[3] === "Z" ? "Z" : m[3].includes(":") ? m[3] : `${m[3].slice(0, 3)}:${m[3].slice(3)}`;
  const t = Date.parse(`${m[1]}T${m[2]}${zone}`);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}
