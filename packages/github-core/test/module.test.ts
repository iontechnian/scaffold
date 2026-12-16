// GH-2: the GitHub module loads beside Tasker (decisions.md D62), its root builds the API client
// from the module's factory once per opened database, and the in-memory fake every later test uses
// behaves like the port says.
import { Scaffold, withNeeds } from "@scaffold/platform-core";
import { TaskerSubjectActivity, taskerModule } from "@scaffold/tasker-core";
import { afterEach, describe, expect, it } from "vitest";
import { createGitHubModule, githubModule, githubRoots, GitHubApiError, type GitHubApi } from "../src/index.js";
import { FakeGitHub } from "./fake-github.js";
// The shared test-database helper (in-memory SQLite, or a fresh Postgres schema).
import { freshDatabase } from "../../tasker-core/test/db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function collect<T>(it: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const x of it) out.push(x);
  return out;
}

describe("githubModule", () => {
  it("opens beside Tasker, with its needs supplied as the server does", async () => {
    const db = await freshDatabase();
    cleanups.push(db.drop);
    const modules = [taskerModule, withNeeds(githubModule, { subjectActivity: new TaskerSubjectActivity() })] as const;
    const svc = await Scaffold.open({ modules, databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
    cleanups.push(() => svc.close());
    expect(githubModule.name).toBe("github");
    expect(Object.keys(githubModule.migrations).every((name) => name.startsWith("github/"))).toBe(true);
    // Tasker still works with GitHub loaded and not connected.
    await svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
    expect((await svc.services.spaces.listSpaces()).map((s) => s.key)).toEqual(["WEB"]);
  });

  it("builds the root's API from the module's factory, once per opened database", () => {
    const fake = new FakeGitHub();
    const rootFor = githubRoots(fake.factory);
    const root = { db: {}, location: ":memory:", database: {}, clock: {}, ids: {} } as never;
    const first = rootFor(root);
    expect(rootFor(root)).toBe(first);
    first.api("tok");
    expect(fake.token).toBe("tok");
    expect(rootFor({ ...(root as object) } as never)).not.toBe(first);
  });

  it("takes a fake API factory for tests", () => {
    const fake = new FakeGitHub();
    expect(createGitHubModule({ api: fake.factory }).name).toBe("github");
  });
});

describe("FakeGitHub", () => {
  it("answers the viewer and repos, and refuses unknown repos and tokens", async () => {
    const fake = new FakeGitHub();
    const api: GitHubApi = fake.factory("good");
    fake.addRepo("acme/web");
    expect((await api.viewer()).data.login).toBe("octocat");
    expect((await api.repo("Acme", "Web")).data).toMatchObject({ owner: "acme", name: "web", default_branch: "main" });
    await expect(api.repo("acme", "nope")).rejects.toMatchObject({ reason: "not_found" });
    // Each client keeps its own token: a refused one doesn't break the good one.
    fake.validTokens = new Set(["good"]);
    await expect(fake.factory("bad").viewer()).rejects.toMatchObject({ reason: "unauthorized" });
    expect((await api.viewer()).data.login).toBe("octocat");
    expect(() => api.pullRequestsUpdatedSince({ owner: "acme", name: "web" }, "yesterday")).toThrow(expect.objectContaining({ code: "VALIDATION", hint: expect.stringContaining("ISO-8601") }));
  });

  it("pages pull requests newest first, stopping at the cutoff, and lists open ones", async () => {
    const fake = new FakeGitHub();
    fake.pageSize = 2;
    fake.addRepo("acme/web");
    const repo = { owner: "acme", name: "web" };
    fake.addPullRequest("acme/web", { title: "One" });
    fake.advance(60_000);
    const since = fake.now.toISOString();
    fake.addPullRequest("acme/web", { title: "Two" });
    fake.advance(60_000);
    fake.addPullRequest("acme/web", { title: "Three" });
    fake.advance(60_000);
    fake.updatePullRequest("acme/web", 2, { state: "merged" });

    const pages = await collect(fake.pullRequestsUpdatedSince(repo, since));
    expect(pages.map((p) => p.pull_requests.map((pr) => pr.number))).toEqual([[2, 3], []]); // a full page reaches nothing older, so the next one is asked for, as on GitHub
    const open = await collect(fake.openPullRequests(repo));
    expect(open.flatMap((p) => p.pull_requests.map((pr) => pr.number))).toEqual([3, 1]);
    expect((await fake.pullRequest(repo, 2)).data).toMatchObject({ state: "merged", merged_at: fake.now.toISOString() });
    expect(fake.calls.map((c) => c.method)).toEqual(["pullRequestsUpdatedSince", "pullRequestsUpdatedSince", "openPullRequests", "pullRequest"]);
    // Reopening clears the close and merge times, as on GitHub.
    fake.updatePullRequest("acme/web", 1, { state: "closed" });
    expect(fake.updatePullRequest("acme/web", 1, { state: "open" })).toMatchObject({ state: "open", closed_at: null, merged_at: null });
  });

  it("fails scripted calls once, including rate limits with a retry time", async () => {
    const fake = new FakeGitHub();
    fake.addRepo("acme/web");
    fake.rateLimitNext("repo", "2026-12-01T13:00:00.000Z");
    const err = await fake.repo("acme", "web").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GitHubApiError);
    expect(err).toMatchObject({ reason: "rate_limited", retryAt: "2026-12-01T13:00:00.000Z", rateLimit: { remaining: 0 } });
    // Only the scripted call is limited: the next one reports the budget as before.
    expect((await fake.repo("acme", "web")).rate_limit?.remaining).toBe(4999);
    fake.failNext("*", "unavailable");
    await expect(collect(fake.openPullRequests({ owner: "acme", name: "web" }))).rejects.toMatchObject({ reason: "unavailable" });
  });

  it("keeps a renamed repo's id and pull requests", async () => {
    const fake = new FakeGitHub();
    const before = fake.addRepo("acme/web");
    fake.addPullRequest("acme/web", { title: "One" });
    fake.renameRepo("acme/web", "acme/site");
    expect((await fake.repo("acme", "site")).data.id).toBe(before.id);
    // The old name still resolves to the renamed repo, as GitHub redirects it.
    expect((await fake.repo("acme", "web")).data).toMatchObject({ id: before.id, name: "site" });
    expect((await fake.pullRequest({ owner: "acme", name: "site" }, 1)).data.url).toBe("https://github.com/acme/site/pull/1");
  });
});
