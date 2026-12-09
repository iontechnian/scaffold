// GH-2: the fetch-based GitHubApi against a stubbed `fetch` (decisions.md D68): REST for the viewer
// and a repository, GraphQL for pull requests with pagination, rate-limit headers, and errors that
// never echo the token.
import { describe, expect, it } from "vitest";
import { ScaffoldError } from "@scaffold/platform-core";
import { FetchGitHubApi, GitHubApiError, parseExpiry, type GraphQlPullRequest } from "../src/index.js";

const TOKEN = "github_pat_SECRET123456789";

interface Sent {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: { query: string; variables: Record<string, unknown> } | null;
}

/** A stubbed fetch answering from a queue; `sent` records each request. */
function stub(...answers: (Response | Error)[]) {
  const sent: Sent[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    sent.push({ url, method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(init.body as string) : null });
    const next = answers.shift();
    if (!next) throw new Error("no answer queued");
    if (next instanceof Error) throw next;
    return next;
  }) as unknown as typeof globalThis.fetch;
  return { sent, fetch };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

const limits = (remaining: number, reset = 1_796_000_000) => ({
  "x-ratelimit-limit": "5000",
  "x-ratelimit-remaining": String(remaining),
  "x-ratelimit-reset": String(reset),
  "x-ratelimit-resource": "core",
});

function pr(number: number, updatedAt: string, extra: Partial<GraphQlPullRequest> = {}): GraphQlPullRequest {
  return {
    number,
    url: `https://github.com/acme/web/pull/${number}`,
    title: `PR ${number}`,
    body: null,
    state: "OPEN",
    isDraft: false,
    updatedAt,
    mergedAt: null,
    closedAt: null,
    headRefName: `WEB-${number}-thing`,
    baseRefName: "main",
    author: { login: "octocat" },
    reviewDecision: null,
    repository: { databaseId: 42, name: "web", owner: { login: "acme" } },
    commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }] },
    ...extra,
  };
}

const page = (nodes: GraphQlPullRequest[], endCursor: string | null, remaining = 4900) =>
  json({
    data: {
      rateLimit: { limit: 5000, remaining, resetAt: "2026-12-09T06:00:00Z" },
      repository: { pullRequests: { pageInfo: { hasNextPage: endCursor !== null, endCursor }, nodes } },
    },
  });

async function collect<T>(it: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const x of it) out.push(x);
  return out;
}

async function failure(p: Promise<unknown>): Promise<GitHubApiError> {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(GitHubApiError);
  return err as GitHubApiError;
}

/** Nothing an error exposes may contain the token. */
function expectNoToken(err: GitHubApiError) {
  const text = JSON.stringify({ message: err.message, hint: err.hint, details: err.details, json: err.toJSON(), stack: err.stack });
  expect(text).not.toContain(TOKEN);
}

describe("FetchGitHubApi over REST", () => {
  it("reads the viewer with the token as a bearer header, its scopes, expiry and rate limit", async () => {
    const { sent, fetch } = stub(
      json({ login: "octocat", id: 1 }, 200, {
        ...limits(4999),
        "x-oauth-scopes": "repo, read:org",
        "github-authentication-token-expiration": "2027-01-31 12:00:00 UTC",
      }),
    );
    const api = new FetchGitHubApi({ token: TOKEN, fetch });
    const { data, rate_limit } = await api.viewer();
    expect(data).toEqual({ login: "octocat", scopes: ["repo", "read:org"], token_expires_at: "2027-01-31T12:00:00.000Z" });
    expect(rate_limit).toEqual({ limit: 5000, remaining: 4999, reset_at: new Date(1_796_000_000_000).toISOString(), resource: "core" });
    expect(sent[0]).toMatchObject({
      url: "https://api.github.com/user",
      method: "GET",
      headers: { Authorization: `Bearer ${TOKEN}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
    });
  });

  it("reports no scopes for a fine-grained token and no rate limit when GitHub sends none", async () => {
    const { fetch } = stub(json({ login: "octocat" }));
    const { data, rate_limit } = await new FetchGitHubApi({ token: TOKEN, fetch }).viewer();
    expect(data).toEqual({ login: "octocat", scopes: null, token_expires_at: null });
    expect(rate_limit).toBeNull();
  });

  it("reads a repository, with its numeric id as text, against a configurable base URL", async () => {
    const { sent, fetch } = stub(
      json({ id: 123456, name: "Web", owner: { login: "Acme" }, default_branch: "trunk", private: true, html_url: "https://ghe.example.com/Acme/Web" }, 200, limits(10)),
    );
    const api = new FetchGitHubApi({ token: TOKEN, fetch, baseUrl: "https://ghe.example.com/api/v3/" });
    const { data, rate_limit } = await api.repo("acme", "web");
    expect(data).toEqual({ id: "123456", owner: "Acme", name: "Web", default_branch: "trunk", private: true, url: "https://ghe.example.com/Acme/Web" });
    expect(rate_limit?.remaining).toBe(10);
    expect(sent[0]!.url).toBe("https://ghe.example.com/api/v3/repos/acme/web");
  });

  it("parses token expiry headers in GitHub's forms", () => {
    expect(parseExpiry("2027-01-31 12:00:00 UTC")).toBe("2027-01-31T12:00:00.000Z");
    expect(parseExpiry("2027-01-31 12:00:00 +0100")).toBe("2027-01-31T11:00:00.000Z");
    expect(parseExpiry("next tuesday")).toBeNull();
    expect(parseExpiry(null)).toBeNull();
  });
});

describe("FetchGitHubApi over GraphQL", () => {
  it("lists pull requests updated since a time, newest first, across pages, stopping at the first older one", async () => {
    const { sent, fetch } = stub(
      page([pr(5, "2026-12-09T05:00:00Z"), pr(4, "2026-12-09T04:00:00Z")], "c1", 4950),
      page([pr(3, "2026-12-09T03:00:00Z"), pr(2, "2026-12-08T23:00:00Z"), pr(1, "2026-12-08T22:00:00Z")], "c2", 4949),
    );
    const api = new FetchGitHubApi({ token: TOKEN, fetch, pageSize: 2 });
    const pages = await collect(api.pullRequestsUpdatedSince({ owner: "acme", name: "web" }, "2026-12-09T00:00:00.000Z"));
    expect(pages.map((p) => p.pull_requests.map((x) => x.number))).toEqual([[5, 4], [3]]);
    expect(pages.map((p) => p.rate_limit?.remaining)).toEqual([4950, 4949]);
    expect(pages[0]!.rate_limit).toEqual({ limit: 5000, remaining: 4950, reset_at: "2026-12-09T06:00:00.000Z", resource: "graphql" });
    // Stopped at PR 2 without asking for the third page.
    expect(sent).toHaveLength(2);
    expect(sent[0]).toMatchObject({ url: "https://api.github.com/graphql", method: "POST" });
    expect(sent[0]!.body!.variables).toEqual({ owner: "acme", name: "web", first: 2, after: null });
    expect(sent[1]!.body!.variables).toMatchObject({ after: "c1" });
    expect(sent[0]!.body!.query).toContain("orderBy: { field: UPDATED_AT, direction: DESC }");
    expect(sent[0]!.body!.query).not.toContain("states:");
  });

  it("keeps a pull request updated exactly at the cutoff", async () => {
    const { fetch } = stub(page([pr(2, "2026-12-09T00:00:00Z"), pr(1, "2026-12-08T23:59:59Z")], null));
    const pages = await collect(new FetchGitHubApi({ token: TOKEN, fetch }).pullRequestsUpdatedSince({ owner: "acme", name: "web" }, "2026-12-09T00:00:00.000Z"));
    expect(pages[0]!.pull_requests.map((x) => x.number)).toEqual([2]);
  });

  it("lists every open pull request until the last page", async () => {
    const { sent, fetch } = stub(page([pr(9, "2026-12-09T05:00:00Z")], "c1"), page([pr(3, "2025-01-01T00:00:00Z")], null));
    const pages = await collect(new FetchGitHubApi({ token: TOKEN, fetch, pageSize: 1 }).openPullRequests({ owner: "acme", name: "web" }));
    expect(pages.flatMap((p) => p.pull_requests.map((x) => x.number))).toEqual([9, 3]);
    expect(sent[0]!.body!.query).toContain("states: [OPEN]");
  });

  it("normalizes state, draft, review decision and checks", async () => {
    const nodes = [
      pr(1, "2026-12-09T05:00:00Z", { isDraft: true, commits: { nodes: [{ commit: { statusCheckRollup: { state: "PENDING" } } }] } }),
      pr(2, "2026-12-09T04:00:00Z", { state: "MERGED", mergedAt: "2026-12-09T04:00:00Z", closedAt: "2026-12-09T04:00:00Z", reviewDecision: "APPROVED" }),
      pr(3, "2026-12-09T03:00:00Z", { state: "CLOSED", reviewDecision: "CHANGES_REQUESTED", commits: { nodes: [{ commit: { statusCheckRollup: { state: "ERROR" } } }] } }),
      pr(4, "2026-12-09T02:00:00Z", { author: null, body: "Task: WEB-4", commits: { nodes: [{ commit: { statusCheckRollup: null } }] } }),
    ];
    const { fetch } = stub(page(nodes, null));
    const [first] = await collect(new FetchGitHubApi({ token: TOKEN, fetch }).openPullRequests({ owner: "acme", name: "web" }));
    expect(first!.pull_requests.map(({ number, state, draft, review_decision, checks, author }) => ({ number, state, draft, review_decision, checks, author }))).toEqual([
      { number: 1, state: "open", draft: true, review_decision: null, checks: "pending", author: "octocat" },
      { number: 2, state: "merged", draft: false, review_decision: "approved", checks: "passing", author: "octocat" },
      { number: 3, state: "closed", draft: false, review_decision: "changes_requested", checks: "failing", author: "octocat" },
      { number: 4, state: "open", draft: false, review_decision: null, checks: null, author: null },
    ]);
    expect(first!.pull_requests[3]).toMatchObject({ repo_id: "42", owner: "acme", name: "web", body: "Task: WEB-4", head_branch: "WEB-4-thing", base_branch: "main" });
  });

  it("reads one pull request, and reports a missing one as not_found", async () => {
    const { sent, fetch } = stub(
      json({ data: { rateLimit: null, repository: { pullRequest: pr(7, "2026-12-09T05:00:00Z") } } }, 200, limits(4000)),
      json({ data: { rateLimit: null, repository: { pullRequest: null } }, errors: [{ type: "NOT_FOUND", message: "Could not resolve to a PullRequest with the number of 8." }] }),
    );
    const api = new FetchGitHubApi({ token: TOKEN, fetch });
    const { data, rate_limit } = await api.pullRequest({ owner: "acme", name: "web" }, 7);
    expect(data).toMatchObject({ number: 7, state: "open", checks: "passing" });
    // No `rateLimit` in the body: the headers' are used.
    expect(rate_limit?.remaining).toBe(4000);
    expect(sent[0]!.body!.variables).toEqual({ owner: "acme", name: "web", number: 7 });
    const err = await failure(api.pullRequest({ owner: "acme", name: "web" }, 8));
    expect(err).toMatchObject({ reason: "not_found", code: "NOT_FOUND" });
    expect(err.message).toContain("Could not resolve to a PullRequest");
  });

  it("maps GraphQL errors on a 200: rate limited with the reset time, forbidden, typed ones invalid, untyped ones unavailable", async () => {
    const { fetch } = stub(
      json({ data: { rateLimit: { limit: 5000, remaining: 0, resetAt: "2026-12-09T06:00:00Z" }, repository: null }, errors: [{ type: "RATE_LIMITED", message: "API rate limit exceeded" }] }),
      json({ data: null, errors: [{ type: "FORBIDDEN", message: "Resource not accessible by personal access token" }] }),
      json({ data: null, errors: [{ type: "undefinedField", message: "Field 'x' doesn't exist" }] }),
      json({ data: null, errors: [{ message: "Something went wrong while executing your query." }] }),
      json({ data: { repository: null }, errors: [{ type: "RATE_LIMITED", message: "API rate limit exceeded" }] }),
    );
    const api = new FetchGitHubApi({ token: TOKEN, fetch });
    const repo = { owner: "acme", name: "web" };
    expect(await failure(collect(api.openPullRequests(repo)))).toMatchObject({ reason: "rate_limited", code: "BLOCKED", retryAt: "2026-12-09T06:00:00.000Z" });
    expect(await failure(api.pullRequest(repo, 1))).toMatchObject({ reason: "forbidden", code: "VALIDATION" });
    expect(await failure(api.pullRequest(repo, 1))).toMatchObject({ reason: "invalid", code: "VALIDATION" });
    // An untyped error is GitHub failing (a timeout inside it), so it may be retried.
    expect(await failure(api.pullRequest(repo, 1))).toMatchObject({ reason: "unavailable", code: "BLOCKED" });
    // A rate limit with no reset time anywhere still says when to retry.
    expect((await failure(api.pullRequest(repo, 1))).retryAt).toEqual(expect.any(String));
  });

  it("waits a minute on a GraphQL secondary limit, whose window isn't spent", async () => {
    const { fetch } = stub(
      json({ data: { rateLimit: { limit: 5000, remaining: 4000, resetAt: "2026-12-09T06:00:00Z" }, repository: null }, errors: [{ type: "RATE_LIMITED", message: "secondary rate limit" }] }),
    );
    const api = new FetchGitHubApi({ token: TOKEN, fetch, now: () => new Date("2026-12-09T05:00:00Z") });
    expect(await failure(api.pullRequest({ owner: "acme", name: "web" }, 1))).toMatchObject({ reason: "rate_limited", retryAt: "2026-12-09T05:01:00.000Z" });
  });

  it("fails on an untyped error beside data, and on a pull request a page left out", async () => {
    const connection = (nodes: (GraphQlPullRequest | null)[]) => ({ rateLimit: null, repository: { pullRequests: { pageInfo: { hasNextPage: false, endCursor: null }, nodes } } });
    const { fetch } = stub(
      json({ data: connection([pr(3, "2026-12-09T05:00:00Z")]), errors: [{ message: "Something went wrong while executing your query." }] }),
      json({ data: connection([pr(3, "2026-12-09T05:00:00Z"), null]), errors: [{ type: "FORBIDDEN", path: ["repository", "pullRequests", "nodes", 1], message: "Resource not accessible" }] }),
      json({ data: connection([null]) }),
    );
    const api = new FetchGitHubApi({ token: TOKEN, fetch });
    const repo = { owner: "acme", name: "web" };
    expect(await failure(collect(api.openPullRequests(repo)))).toMatchObject({ reason: "unavailable" });
    expect(await failure(collect(api.openPullRequests(repo)))).toMatchObject({ reason: "forbidden", message: expect.stringContaining("left out a pull request") });
    expect(await failure(collect(api.openPullRequests(repo)))).toMatchObject({ reason: "unavailable" });
  });

  it("returns the data of a partial error, such as checks the token may not read", async () => {
    const node = pr(3, "2026-12-09T05:00:00Z", { commits: { nodes: [{ commit: { statusCheckRollup: null } }] } });
    const { fetch } = stub(
      json({
        data: { rateLimit: null, repository: { pullRequests: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [node] } } },
        errors: [{ type: "FORBIDDEN", path: ["repository", "pullRequests", "nodes", 0, "commits"], message: "Resource not accessible by personal access token" }],
      }),
    );
    const [first] = await collect(new FetchGitHubApi({ token: TOKEN, fetch }).openPullRequests({ owner: "acme", name: "web" }));
    expect(first!.pull_requests).toMatchObject([{ number: 3, checks: null }]);
    // The error comes with the page, so a null `checks` GitHub withheld can be told from an empty one.
    expect(first!.partial).toEqual([{ type: "FORBIDDEN", path: "repository.pullRequests.nodes.0.commits", message: "Resource not accessible by personal access token" }]);
  });

  it("reports no partial errors when there were none", async () => {
    const { fetch } = stub(json({ data: { rateLimit: null, repository: { pullRequest: pr(1, "2026-12-09T05:00:00Z") } } }));
    expect(await new FetchGitHubApi({ token: TOKEN, fetch }).pullRequest({ owner: "acme", name: "web" }, 1)).not.toHaveProperty("partial");
  });

  it("refuses a `since` that isn't a time before calling GitHub, naming the format", () => {
    const { sent, fetch } = stub();
    const api = new FetchGitHubApi({ token: TOKEN, fetch });
    let err: unknown;
    try {
      api.pullRequestsUpdatedSince({ owner: "acme", name: "web" }, "yesterday");
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ScaffoldError);
    expect(err).not.toBeInstanceOf(GitHubApiError);
    expect(err).toMatchObject({ code: "VALIDATION", hint: expect.stringContaining("ISO-8601") });
    expect(sent).toEqual([]);
  });

  it("derives the GraphQL endpoint of a GitHub Enterprise Server base URL", async () => {
    const { sent, fetch } = stub(json({ data: { rateLimit: null, repository: { pullRequest: pr(1, "2026-12-09T05:00:00Z") } } }));
    await new FetchGitHubApi({ token: TOKEN, fetch, baseUrl: "https://ghe.example.com/api/v3" }).pullRequest({ owner: "acme", name: "web" }, 1);
    expect(sent[0]!.url).toBe("https://ghe.example.com/api/graphql");
  });
});

describe("FetchGitHubApi errors", () => {
  const now = () => new Date("2026-12-09T05:00:00Z");

  it("maps HTTP statuses to reasons with GitHub's message and a hint", async () => {
    const { fetch } = stub(
      json({ message: "Bad credentials" }, 401, limits(59)),
      json({ message: "Resource not accessible by personal access token" }, 403, limits(4000)),
      json({ message: "Not Found" }, 404),
      json({ message: "Validation Failed" }, 422),
      new Response("<html>oops</html>", { status: 502 }),
    );
    const api = new FetchGitHubApi({ token: TOKEN, fetch, now });
    const unauthorized = await failure(api.viewer());
    expect(unauthorized).toMatchObject({ reason: "unauthorized", status: 401, code: "VALIDATION", message: "GitHub refused reading the token's user (401: Bad credentials)." });
    expect(unauthorized.hint).toMatch(/reconnect/i);
    expect(unauthorized.rateLimit?.remaining).toBe(59);
    expect(await failure(api.repo("acme", "web"))).toMatchObject({ reason: "forbidden", status: 403 });
    expect(await failure(api.repo("acme", "nope"))).toMatchObject({ reason: "not_found", status: 404, code: "NOT_FOUND", message: "GitHub refused reading repository acme/nope (404: Not Found)." });
    expect(await failure(api.viewer())).toMatchObject({ reason: "invalid", status: 422 });
    expect(await failure(api.viewer())).toMatchObject({ reason: "unavailable", status: 502, code: "BLOCKED", message: "GitHub refused reading the token's user (502)." });
  });

  it("recognises rate limits: retry-after, nothing remaining until the reset, and a secondary limit", async () => {
    const { fetch } = stub(
      json({ message: "You have exceeded a secondary rate limit" }, 403, { "retry-after": "30" }),
      json({ message: "API rate limit exceeded" }, 403, limits(0, 1_796_000_000)),
      json({ message: "You have exceeded a secondary rate limit" }, 403),
      json({ message: "Too many requests" }, 429, { "retry-after": "5" }),
    );
    const api = new FetchGitHubApi({ token: TOKEN, fetch, now });
    expect(await failure(api.viewer())).toMatchObject({ reason: "rate_limited", code: "BLOCKED", retryAt: "2026-12-09T05:00:30.000Z", details: { reason: "rate_limited", retry_at: "2026-12-09T05:00:30.000Z" } });
    expect(await failure(api.viewer())).toMatchObject({ reason: "rate_limited", retryAt: new Date(1_796_000_000_000).toISOString() });
    expect(await failure(api.viewer())).toMatchObject({ reason: "rate_limited", retryAt: "2026-12-09T05:01:00.000Z" });
    expect(await failure(api.viewer())).toMatchObject({ reason: "rate_limited", status: 429, retryAt: "2026-12-09T05:00:05.000Z" });
  });

  it("reports a 2xx answer that isn't JSON as unavailable", async () => {
    const { fetch } = stub(new Response("<html>Sign in to the Wi-Fi</html>", { status: 200 }), new Response("", { status: 200 }));
    const api = new FetchGitHubApi({ token: TOKEN, fetch });
    expect(await failure(api.viewer())).toMatchObject({ reason: "unavailable", status: 200 });
    expect(await failure(api.pullRequest({ owner: "acme", name: "web" }, 1))).toMatchObject({ reason: "unavailable" });
  });

  it("gives up on a call GitHub doesn't answer in time", async () => {
    const hang = ((_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason)))) as unknown as typeof globalThis.fetch;
    const err = await failure(new FetchGitHubApi({ token: TOKEN, fetch: hang, timeoutMs: 20 }).viewer());
    expect(err).toMatchObject({ reason: "unavailable", message: "Could not reach GitHub reading the token's user: no answer within 0.02 s" });
  });

  it("falls back to the default timeout for an unusable one", async () => {
    const { fetch } = stub(json({ login: "octocat" }), json({ login: "octocat" }));
    for (const timeoutMs of [Number.POSITIVE_INFINITY, Number.NaN]) {
      expect((await new FetchGitHubApi({ token: TOKEN, fetch, timeoutMs }).viewer()).data.login).toBe("octocat");
    }
  });

  it("falls back to the default page size for an unusable one", async () => {
    const { sent, fetch } = stub(page([], null), page([], null));
    await collect(new FetchGitHubApi({ token: TOKEN, fetch, pageSize: Number.NaN }).openPullRequests({ owner: "acme", name: "web" }));
    await collect(new FetchGitHubApi({ token: TOKEN, fetch, pageSize: 2.5 }).openPullRequests({ owner: "acme", name: "web" }));
    expect(sent.map((s) => s.body!.variables.first)).toEqual([50, 2]);
  });

  it("reports a network failure as unavailable", async () => {
    const { fetch } = stub(new TypeError("fetch failed"));
    expect(await failure(new FetchGitHubApi({ token: TOKEN, fetch }).viewer())).toMatchObject({ reason: "unavailable", status: null, message: "Could not reach GitHub reading the token's user: fetch failed" });
  });

  it("never echoes the token, even when GitHub's message or a network error contains it", async () => {
    const { fetch } = stub(
      json({ message: `Bad credentials for ${TOKEN}` }, 401),
      new TypeError(`connect failed with Authorization: Bearer ${TOKEN}`),
      json({ data: null, errors: [{ message: `token ${TOKEN} lacks scopes`, type: "INSUFFICIENT_SCOPES" }] }),
    );
    const api = new FetchGitHubApi({ token: TOKEN, fetch });
    for (const call of [api.viewer(), api.repo("acme", "web"), api.pullRequest({ owner: "acme", name: "web" }, 1)]) {
      const err = await failure(call);
      expectNoToken(err);
      expect(err.message).toContain("[token]");
    }
  });

  it("cuts GitHub's long messages short", async () => {
    const { fetch } = stub(json({ message: "x".repeat(1000) }, 422));
    const err = await failure(new FetchGitHubApi({ token: TOKEN, fetch }).viewer());
    expect(err.message.length).toBeLessThan(300);
  });
});
