// GH-7 (docs/suite/github.md §6, decisions.md D66): polling sync per repository. Incremental cursors
// with an overlap, a pass cut short leaving the cursor (and the next pass covering the gap), the
// first pass's 30-day window plus every open PR, linking and state changes as activity, the lease
// (two first passes at once), the 30-second skip of "sync now", rate-limit backoff and one repo's
// failure not stopping the others. Everything runs against the in-memory FakeGitHub.
import { randomBytes } from "node:crypto";
import { Scaffold, withNeeds } from "@scaffold/platform-core";
import { TaskerSubjectActivity, taskerModule } from "@scaffold/tasker-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GitHubApi, GitHubApiFactory } from "../src/api/github-api.port.js";
import type { PullRequestPage } from "../src/api/github-api.types.js";
import { GitHubApiError } from "../src/api/github-api-error.js";
import { createGitHubModule, CURSOR_OVERLAP_MS, PullRequestDetail, PullRequestSummary, SpaceRepoPart, type GitHubConnectionDTO } from "../src/index.js";
import { FakeGitHub } from "./fake-github.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const TOKEN = "github_pat_11AAAAAAA0secretvalue9fQ2";
const DAY = 24 * 60 * 60_000;

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  while (cleanups.length) await cleanups.pop()!();
});

let fake: FakeGitHub;
/** Wraps the fake's clients, e.g. to fail a later page; identity by default. */
let wrap: (api: GitHubApi) => GitHubApi;
beforeEach(() => {
  fake = new FakeGitHub();
  fake.validTokens = new Set([TOKEN]);
  wrap = (api) => api;
  vi.stubEnv("SCAFFOLD_SECRET_KEY", randomBytes(32).toString("base64"));
  // The server's clock (systemClock) and GitHub's (the fake's) move together.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(fake.now);
});

/** Moves both clocks. */
const tick = (ms: number) => vi.setSystemTime(fake.advance(ms));

/** As the server composes it: WEB and APP share acme/web, OPS has acme/ops; WEB-1..2, APP-1, OPS-1 exist. */
async function open(connect = true) {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const factory: GitHubApiFactory = (token) => wrap(fake.factory(token));
  const modules = [
    withNeeds(taskerModule, { spaceParts: [new SpaceRepoPart()], detailEnrichers: [new PullRequestDetail()], summaryEnrichers: [new PullRequestSummary()] }),
    withNeeds(createGitHubModule({ api: factory }), { subjectActivity: new TaskerSubjectActivity() }),
  ] as const;
  const svc = await Scaffold.open({ modules, databaseUrl: db.url, actor: { id: "alice", kind: "human", display_name: "Alice" } });
  cleanups.push(() => svc.close());
  const s = svc.services;
  for (const [name, key] of [["Website", "WEB"], ["Mobile", "APP"], ["Operations", "OPS"]] as const) await s.spaces.createSpace({ name, key });
  await s.githubConnection.connect({ token: TOKEN });
  fake.addRepo("acme/web");
  fake.addRepo("acme/ops");
  await s.spaceRepos.set("WEB", { repo: "acme/web" });
  await s.spaceRepos.set("APP", { repo: "acme/web" });
  await s.spaceRepos.set("OPS", { repo: "acme/ops" });
  await s.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Login" }, { title: "Signup" }] });
  await s.taskWrites.createTasks({ space: "APP", tasks: [{ title: "App login" }] });
  await s.taskWrites.createTasks({ space: "OPS", tasks: [{ title: "Deploy" }] });
  if (!connect) await s.githubConnection.disconnect();
  fake.calls.length = 0;
  return svc;
}

type Svc = Awaited<ReturnType<typeof open>>;
const prsOf = async (svc: Svc, ref: string) => ((await svc.services.tasks.getTask(ref)).pull_requests ?? []).map((p) => `${p.repo}#${p.number} ${p.state}`);
const history = async (svc: Svc, ref: string) => (await svc.services.tasks.getTask(ref)).recent_activity.filter((e) => e.action.startsWith("github_pr")).map((e) => e.action).sort();
const repoOf = (report: Awaited<ReturnType<Svc["services"]["pullRequestSync"]["syncAll"]>>, repo: string) => report.repos.find((r) => r.repo === repo)!;
const status = async (svc: Svc, repo: string) => ((await svc.services.githubConnection.status()) as GitHubConnectionDTO).repos!.find((r) => r.repo === repo)!;
const callsOf = (method: string) => fake.calls.filter((c) => c.method === method);

describe("PullRequestSync: the first pass", () => {
  it("walks back 30 days, then lists every open PR, linking on first sight; older closed PRs are left", async () => {
    const svc = await open();
    const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
    fake.addPullRequest("acme/web", { title: "Old open WEB-2", head_branch: "WEB-2-signup", updated_at: ago(60) });
    fake.addPullRequest("acme/web", { title: "Old merged WEB-1", state: "merged", merged_at: ago(60), closed_at: ago(60), updated_at: ago(60) });
    fake.addPullRequest("acme/web", { title: "WEB-1: login", head_branch: "WEB-1-login", draft: true, updated_at: ago(10) });

    const report = await svc.services.pullRequestSync.syncAll();
    expect(report.skipped).toBeNull();
    expect(repoOf(report, "acme/web")).toMatchObject({ outcome: "synced", spaces: ["APP", "WEB"], pull_requests: 2, changed: 2, error: null });
    expect(repoOf(report, "acme/ops")).toMatchObject({ outcome: "synced", pull_requests: 0 });
    // The 30-day window, then the open PRs (the draft again, already seen, isn't written twice).
    const since = callsOf("pullRequestsUpdatedSince").map((c) => c.args[1]);
    expect(since).toContain(new Date(Date.now() - 30 * DAY).toISOString());
    expect(callsOf("openPullRequests")).toHaveLength(2);

    expect(await prsOf(svc, "WEB-1")).toEqual(["acme/web#3 open"]);
    expect(await prsOf(svc, "WEB-2")).toEqual(["acme/web#1 open"]);
    expect(await history(svc, "WEB-2")).toEqual(["github_pr_linked"]);
    // The cursor is the newest update seen.
    expect((await status(svc, "acme/web")).cursor).toBe(new Date(Date.now() - 10 * DAY).toISOString());
  });

  it("sets the cursor to the window's start on a repo with nothing in it, so the next pass is incremental", async () => {
    const svc = await open();
    await svc.services.pullRequestSync.syncAll();
    expect((await status(svc, "acme/ops")).cursor).toBe(new Date(Date.now() - 30 * DAY).toISOString());
    tick(5 * 60_000);
    fake.calls.length = 0;
    await svc.services.pullRequestSync.syncAll();
    expect(callsOf("openPullRequests")).toHaveLength(0);
  });
});

describe("PullRequestSync: incremental passes", () => {
  it("walks back to the cursor minus the overlap, logs state changes in the linked task's history, and moves the cursor", async () => {
    const svc = await open();
    fake.addPullRequest("acme/web", { title: "WEB-1: login" });
    await svc.services.pullRequestSync.syncAll();
    const first = (await status(svc, "acme/web")).cursor!;

    tick(10 * 60_000);
    fake.updatePullRequest("acme/web", 1, { state: "merged" });
    fake.calls.length = 0;
    const report = await svc.services.pullRequestSync.syncAll();
    expect(repoOf(report, "acme/web")).toMatchObject({ outcome: "synced", pull_requests: 1, changed: 1 });
    expect(callsOf("pullRequestsUpdatedSince").find((c) => (c.args[0] as { name: string }).name === "web")!.args[1]).toBe(new Date(Date.parse(first) - CURSOR_OVERLAP_MS).toISOString());
    expect(callsOf("openPullRequests")).toHaveLength(0);
    expect(await prsOf(svc, "WEB-1")).toEqual(["acme/web#1 merged"]);
    expect(await history(svc, "WEB-1")).toEqual(["github_pr_linked", "github_pr_state_changed"]);
    expect((await status(svc, "acme/web")).cursor).toBe(fake.now.toISOString());

    // Nothing new: the PR inside the overlap is read again and changes nothing; the cursor stays.
    tick(60_000);
    const again = await svc.services.pullRequestSync.syncAll();
    expect(repoOf(again, "acme/web")).toMatchObject({ outcome: "synced", pull_requests: 1, changed: 0 });
    expect(await history(svc, "WEB-1")).toHaveLength(2);
  });

  it("leaves the cursor when a pass is cut short by an error, and the next pass covers the gap", async () => {
    const svc = await open();
    await svc.services.pullRequestSync.syncAll();
    const before = await status(svc, "acme/web");

    tick(10 * 60_000);
    for (const title of ["WEB-1 a", "WEB-2 b", "APP-1 c"]) {
      fake.addPullRequest("acme/web", { title });
      tick(1000);
    }
    fake.pageSize = 1;
    // The second page fails.
    wrap = (api) => ({
      ...api,
      pullRequestsUpdatedSince: (repo, since) =>
        (async function* (): AsyncGenerator<PullRequestPage> {
          let n = 0;
          for await (const page of api.pullRequestsUpdatedSince(repo, since)) {
            if (++n === 2) throw new GitHubApiError("unavailable", "GitHub failed (502: Bad Gateway).", 502);
            yield page;
          }
        })(),
    });
    const cut = await svc.services.pullRequestSync.syncAll();
    expect(repoOf(cut, "acme/web")).toMatchObject({ outcome: "failed", pull_requests: 1, error: expect.stringContaining("502") });
    const after = await status(svc, "acme/web");
    expect(after.cursor).toBe(before.cursor);
    expect(after.last_synced_at).toBe(before.last_synced_at);
    expect(after.last_error).toContain("502");
    expect(after.syncing).toBe(false);
    // Only the newest PR got in.
    expect(await prsOf(svc, "APP-1")).toEqual(["acme/web#3 open"]);
    expect(await prsOf(svc, "WEB-1")).toEqual([]);

    wrap = (api) => api;
    tick(60_000);
    const next = await svc.services.pullRequestSync.syncAll();
    expect(repoOf(next, "acme/web")).toMatchObject({ outcome: "synced", pull_requests: 3, changed: 2, error: null });
    expect(await prsOf(svc, "WEB-1")).toEqual(["acme/web#1 open"]);
    expect(await prsOf(svc, "WEB-2")).toEqual(["acme/web#2 open"]);
    expect((await status(svc, "acme/web")).last_error).toBeNull();
  });

  it("stops between pages when the signal aborts, releasing the lease and leaving the cursor", async () => {
    const svc = await open();
    await svc.services.pullRequestSync.syncAll();
    const before = (await status(svc, "acme/web")).cursor;
    tick(10 * 60_000);
    fake.addPullRequest("acme/web", { title: "WEB-1 a" });
    tick(1000);
    fake.addPullRequest("acme/web", { title: "WEB-2 b" });
    fake.pageSize = 1;
    const stop = new AbortController();
    wrap = (api) => ({
      ...api,
      pullRequestsUpdatedSince: (repo, since) =>
        (async function* (): AsyncGenerator<PullRequestPage> {
          for await (const page of api.pullRequestsUpdatedSince(repo, since)) {
            yield page;
            stop.abort();
          }
        })(),
    });
    const report = await svc.services.pullRequestSync.syncAll({ signal: stop.signal });
    // acme/ops (first, empty) completed; acme/web stopped after its first page.
    expect(report.repos.map((r) => r.outcome)).toEqual(["synced", "stopped"]);
    const after = await status(svc, "acme/web");
    expect(after).toMatchObject({ cursor: before, syncing: false });
  });
});

describe("PullRequestSync: one process per repo", () => {
  it("two first passes at once: one takes the lease, the other reports busy, and nothing is written twice", async () => {
    const svc = await open();
    fake.addPullRequest("acme/web", { title: "WEB-1: login" });
    const other = await svc.as({ id: "bob", kind: "human" });
    // Both passes are on one repo, and the walk of whichever takes the lease waits until the other
    // pass has answered: the lease is then certainly held while the other asks for it, on Postgres's
    // pool as on SQLite's one connection (no deadlock: only one pass can be walking).
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    wrap = (api) => ({
      ...api,
      pullRequestsUpdatedSince: (repo, since) =>
        (async function* (): AsyncGenerator<PullRequestPage> {
          await gate;
          yield* api.pullRequestsUpdatedSince(repo, since);
        })(),
    });
    const pa = svc.services.pullRequestSync.syncAll({ space: "WEB" });
    const pb = other.services.pullRequestSync.syncAll({ space: "WEB" });
    void Promise.race([pa, pb]).then(release);
    const [a, b] = await Promise.all([pa, pb]);
    expect([repoOf(a, "acme/web").outcome, repoOf(b, "acme/web").outcome].sort()).toEqual(["busy", "synced"]);
    expect(callsOf("pullRequestsUpdatedSince")).toHaveLength(1);
    expect(callsOf("openPullRequests")).toHaveLength(1);
    const cached = (await svc.services.activity.getActivity({ subject: "github-pr://", limit: 500 })).entries.filter((e) => e.action === "github_pr_cached");
    expect(cached).toHaveLength(1);
    expect(await history(svc, "WEB-1")).toEqual(["github_pr_linked"]);
  });

  it("a lease that ran out (a process that died) is taken over", async () => {
    const svc = await open();
    await svc.services.pullRequestSync.syncAll();
    // Another process holds acme/web's lease, and dies.
    const db = (svc as unknown as { opened: { root: { db: any } } }).opened.root.db;
    await db.updateTable("github_repo_sync").set({ lease_until: new Date(Date.now() + 10 * 60_000).toISOString(), lease_owner: "other" }).execute();
    tick(60_000);
    expect(repoOf(await svc.services.pullRequestSync.syncAll(), "acme/web").outcome).toBe("busy");
    expect((await status(svc, "acme/web")).syncing).toBe(true);
    tick(10 * 60_000);
    expect(repoOf(await svc.services.pullRequestSync.syncAll(), "acme/web").outcome).toBe("synced");
  });
});

describe("PullRequestSync.syncNow", () => {
  it("skips a repo synced less than 30 seconds ago and reports it fresh", async () => {
    const svc = await open();
    expect(repoOf(await svc.services.pullRequestSync.syncNow(), "acme/web").outcome).toBe("synced");
    tick(10_000);
    fake.calls.length = 0;
    const again = await svc.services.pullRequestSync.syncNow();
    expect(again.repos.map((r) => r.outcome)).toEqual(["fresh", "fresh"]);
    expect(fake.calls).toHaveLength(0);
    tick(21_000);
    expect(repoOf(await svc.services.pullRequestSync.syncNow(), "acme/web").outcome).toBe("synced");
  });

  it("syncs one space's repo, and refuses a space without one", async () => {
    const svc = await open();
    const report = await svc.services.pullRequestSync.syncNow({ space: "OPS" });
    expect(report.repos.map((r) => r.repo)).toEqual(["acme/ops"]);
    await svc.services.spaces.createSpace({ name: "Docs", key: "DOC" });
    await expect(svc.services.pullRequestSync.syncNow({ space: "DOC" })).rejects.toMatchObject({ code: "VALIDATION", hint: expect.stringContaining("github repo set") });
  });

  it("leaves out archived spaces: a repo only they have isn't synced", async () => {
    const svc = await open();
    await svc.services.spaces.updateSpace({ space: "OPS", archived: true });
    const report = await svc.services.pullRequestSync.syncAll();
    expect(report.repos.map((r) => `${r.repo} ${r.spaces.join(",")}`)).toEqual(["acme/web APP,WEB"]);
    await expect(svc.services.pullRequestSync.syncNow({ space: "OPS" })).rejects.toMatchObject({ code: "VALIDATION" });
  });

  it("skips everything, with the reason, when GitHub isn't connected", async () => {
    const svc = await open(false);
    const report = await svc.services.pullRequestSync.syncNow();
    expect(report).toEqual({ skipped: { message: "GitHub isn't connected.", hint: expect.stringContaining("connect") }, repos: [] });
    expect(fake.calls).toHaveLength(0);
  });
});

describe("PullRequestSync: rate limits and failures", () => {
  it("on GitHub's rate limit, records rate_limited_until on every repo and waits until then", async () => {
    const svc = await open();
    const until = new Date(Date.now() + 15 * 60_000).toISOString();
    fake.rateLimitNext("pullRequestsUpdatedSince", until);
    const report = await svc.services.pullRequestSync.syncAll();
    expect(report.repos.map((r) => [r.repo, r.outcome, r.rate_limited_until])).toEqual([
      ["acme/ops", "rate_limited", until],
      ["acme/web", "rate_limited", until],
    ]);
    // Only the first repo called GitHub: the budget is the token's.
    expect(callsOf("pullRequestsUpdatedSince")).toHaveLength(1);
    expect((await status(svc, "acme/web")).rate_limited_until).toBe(until);

    tick(5 * 60_000);
    fake.calls.length = 0;
    expect((await svc.services.pullRequestSync.syncAll()).repos.map((r) => r.outcome)).toEqual(["rate_limited", "rate_limited"]);
    expect(fake.calls).toHaveLength(0);

    tick(11 * 60_000);
    expect((await svc.services.pullRequestSync.syncAll()).repos.map((r) => r.outcome)).toEqual(["synced", "synced"]);
    expect((await status(svc, "acme/web")).rate_limited_until).toBeNull();
  });

  it("below the reserve of 100 points stops before the next page, keeping the cursor, until the window resets; a last page completes", async () => {
    const svc = await open();
    await svc.services.pullRequestSync.syncAll();
    const cursor = (await status(svc, "acme/web")).cursor;
    tick(10 * 60_000);
    for (const title of ["WEB-1", "WEB-2", "APP-1"]) {
      fake.addPullRequest("acme/web", { title });
      tick(1000);
    }
    fake.pageSize = 1;
    const reset = new Date(Date.now() + 20 * 60_000).toISOString();
    fake.rateLimit = { limit: 5000, remaining: 99, reset_at: reset, resource: "graphql" };
    fake.calls.length = 0;
    const report = await svc.services.pullRequestSync.syncAll();
    // acme/ops's one page was its last, so its walk completes (and is kept); the budget is low, so
    // acme/web waits without calling GitHub.
    expect(report.repos.map((r) => [r.repo, r.outcome, r.rate_limited_until])).toEqual([
      ["acme/ops", "synced", reset],
      ["acme/web", "rate_limited", reset],
    ]);
    expect(callsOf("pullRequestsUpdatedSince")).toHaveLength(1);
    expect((await status(svc, "acme/ops")).last_synced_at).toBe(report.repos[0]!.last_synced_at);
    expect((await status(svc, "acme/web")).cursor).toBe(cursor);

    // After the reset, still low: acme/web uses its first page and asks for no second one.
    tick(21 * 60_000);
    fake.rateLimit = { limit: 5000, remaining: 99, reset_at: new Date(Date.now() + 20 * 60_000).toISOString(), resource: "graphql" };
    fake.calls.length = 0;
    const cut = repoOf(await svc.services.pullRequestSync.syncAll({ space: "WEB" }), "acme/web");
    expect(cut).toMatchObject({ outcome: "rate_limited", pull_requests: 1 });
    expect(callsOf("pullRequestsUpdatedSince")).toHaveLength(1);
    expect((await status(svc, "acme/web")).cursor).toBe(cursor);

    fake.rateLimit = { limit: 5000, remaining: 5000, reset_at: null, resource: "graphql" };
    tick(21 * 60_000);
    expect(repoOf(await svc.services.pullRequestSync.syncAll(), "acme/web")).toMatchObject({ outcome: "synced", pull_requests: 3, rate_limited_until: null });
    expect(await prsOf(svc, "WEB-1")).toEqual(["acme/web#1 open"]);
    expect((await status(svc, "acme/web")).rate_limited_until).toBeNull();
  });

  it("a PR that can't be stored doesn't stop the others; the cursor stops at it, so the next pass tries it again", async () => {
    const svc = await open();
    await svc.services.pullRequestSync.syncAll();
    tick(10 * 60_000);
    fake.addPullRequest("acme/web", { title: "WEB-1 a" });
    tick(1000);
    fake.addPullRequest("acme/web", { title: "WEB-2 b" });
    const upsert = svc.services.pullRequests.upsertFromGitHub.bind(svc.services.pullRequests);
    const spy = vi.spyOn(svc.services.pullRequests.constructor.prototype as { upsertFromGitHub: typeof upsert }, "upsertFromGitHub").mockImplementation(async function (this: unknown, pr) {
      if (pr.number === 1) throw new Error("database hiccup");
      return upsert(pr);
    });
    const report = repoOf(await svc.services.pullRequestSync.syncAll(), "acme/web");
    expect(report).toMatchObject({ outcome: "synced", pull_requests: 2, changed: 1, error: expect.stringContaining("#1: database hiccup") });
    expect(await prsOf(svc, "WEB-2")).toEqual(["acme/web#2 open"]);
    const failedAt = new Date(Date.now() - 1000).toISOString();
    expect((await status(svc, "acme/web")).cursor).toBe(failedAt);

    spy.mockRestore();
    tick(60_000);
    expect(repoOf(await svc.services.pullRequestSync.syncAll(), "acme/web")).toMatchObject({ outcome: "synced", error: null });
    expect(await prsOf(svc, "WEB-1")).toEqual(["acme/web#1 open"]);
  });

  it("re-reads the open PRs while a cached one's checks are pending, since CI finishing doesn't change updated_at", async () => {
    const svc = await open();
    const pr = fake.addPullRequest("acme/web", { title: "WEB-1", checks: "pending" });
    await svc.services.pullRequestSync.syncAll();
    // A later PR moves the cursor well past the pending one.
    tick(10 * 60_000);
    fake.addPullRequest("acme/web", { title: "WEB-2" });
    await svc.services.pullRequestSync.syncAll();
    tick(10 * 60_000);
    // Checks finish on GitHub without touching updated_at.
    fake.updatePullRequest("acme/web", 1, { checks: "passing", updated_at: pr.updated_at });
    fake.calls.length = 0;
    await svc.services.pullRequestSync.syncAll();
    expect(callsOf("openPullRequests")).toHaveLength(1);
    expect((await svc.services.tasks.getTask("WEB-1")).pull_requests[0]!.checks).toBe("passing");
    fake.calls.length = 0;
    tick(60_000);
    await svc.services.pullRequestSync.syncAll();
    expect(callsOf("openPullRequests")).toHaveLength(0);
  });

  it("connecting a new token forgets the old one's rate limits", async () => {
    const svc = await open();
    fake.rateLimitNext("pullRequestsUpdatedSince", new Date(Date.now() + 3600_000).toISOString());
    await svc.services.pullRequestSync.syncAll();
    expect((await status(svc, "acme/web")).rate_limited_until).not.toBeNull();
    await svc.services.githubConnection.connect({ token: TOKEN });
    expect((await status(svc, "acme/web")).rate_limited_until).toBeNull();
    expect((await svc.services.pullRequestSync.syncAll()).repos.map((r) => r.outcome)).toEqual(["synced", "synced"]);
  });

  it("a space newly given a repo another space already syncs gets its open PRs linked on the next pass", async () => {
    const svc = await open();
    await svc.services.spaceRepos.clear("APP");
    fake.addPullRequest("acme/web", { title: "APP-1 old work", updated_at: new Date(Date.now() - 60 * DAY).toISOString() });
    await svc.services.pullRequestSync.syncAll();
    tick(60 * 60_000);
    await svc.services.pullRequestSync.syncAll();
    expect(await prsOf(svc, "APP-1")).toEqual([]);
    await svc.services.spaceRepos.set("APP", { repo: "acme/web" });
    tick(60_000);
    await svc.services.pullRequestSync.syncAll();
    expect(await prsOf(svc, "APP-1")).toEqual(["acme/web#1 open"]);
  });

  it("one repo's failure is recorded on it and the others go on", async () => {
    const svc = await open();
    fake.addPullRequest("acme/web", { title: "WEB-1" });
    fake.failNext("pullRequestsUpdatedSince", "not_found", "GitHub found nothing reading acme/ops.");
    const report = await svc.services.pullRequestSync.syncAll();
    expect(repoOf(report, "acme/ops")).toMatchObject({ outcome: "failed", error: expect.stringContaining("acme/ops") });
    expect(repoOf(report, "acme/web")).toMatchObject({ outcome: "synced", pull_requests: 1 });
    const ops = await status(svc, "acme/ops");
    expect(ops).toMatchObject({ cursor: null, last_synced_at: null, last_error: expect.stringContaining("token has access") });
  });

  it("records what GitHub withheld on a complete pass", async () => {
    const svc = await open();
    fake.addPullRequest("acme/web", { title: "WEB-1" });
    wrap = (api) => ({
      ...api,
      pullRequestsUpdatedSince: (repo, since) =>
        (async function* (): AsyncGenerator<PullRequestPage> {
          for await (const page of api.pullRequestsUpdatedSince(repo, since)) yield { ...page, partial: [{ type: "FORBIDDEN", path: "repository.pullRequests.nodes.0.commits", message: "Resource not accessible by personal access token" }] };
        })(),
    });
    const report = await svc.services.pullRequestSync.syncAll();
    expect(repoOf(report, "acme/web")).toMatchObject({ outcome: "synced", error: expect.stringContaining("Resource not accessible") });
    expect((await status(svc, "acme/web")).last_error).toContain("withheld");
  });
});

describe("PullRequestSync: follow-up cases", () => {
  it("a rewind while a pass runs (a space given the repo) survives the pass, so the next pass is a first pass", async () => {
    const svc = await open();
    await svc.services.spaceRepos.clear("APP");
    fake.addPullRequest("acme/web", { title: "APP-1 old work", updated_at: new Date(Date.now() - 60 * DAY).toISOString() });
    await svc.services.pullRequestSync.syncAll();
    tick(60 * 60_000);
    // During the next pass's walk, an admin gives APP the repo.
    wrap = (api) => ({
      ...api,
      pullRequestsUpdatedSince: (repo, since) =>
        (async function* (): AsyncGenerator<PullRequestPage> {
          if (repo.name === "web") await svc.services.spaceRepos.set("APP", { repo: "acme/web" });
          yield* api.pullRequestsUpdatedSince(repo, since);
        })(),
    });
    expect(repoOf(await svc.services.pullRequestSync.syncAll(), "acme/web").outcome).toBe("synced");
    expect((await status(svc, "acme/web")).cursor).toBeNull();
    wrap = (api) => api;
    tick(60_000);
    await svc.services.pullRequestSync.syncAll();
    expect(await prsOf(svc, "APP-1")).toEqual(["acme/web#1 open"]);
  });

  it("an open PR older than the cursor that couldn't be stored makes the next pass list the open PRs again", async () => {
    const svc = await open();
    fake.addPullRequest("acme/web", { title: "WEB-1 old", updated_at: new Date(Date.now() - 60 * DAY).toISOString() });
    const upsert = svc.services.pullRequests.upsertFromGitHub.bind(svc.services.pullRequests);
    const spy = vi.spyOn(svc.services.pullRequests.constructor.prototype as { upsertFromGitHub: typeof upsert }, "upsertFromGitHub").mockImplementation(async function (this: unknown, pr) {
      if (pr.number === 1) throw new Error("database hiccup");
      return upsert(pr);
    });
    expect(repoOf(await svc.services.pullRequestSync.syncAll(), "acme/web")).toMatchObject({ outcome: "synced", error: expect.stringContaining("#1") });
    spy.mockRestore();
    tick(60_000);
    fake.calls.length = 0;
    await svc.services.pullRequestSync.syncAll({ space: "WEB" });
    expect(callsOf("openPullRequests")).toHaveLength(1);
    expect(await prsOf(svc, "WEB-1")).toEqual(["acme/web#1 open"]);
    // Stored now: the pass after lists no open PRs.
    tick(60_000);
    fake.calls.length = 0;
    await svc.services.pullRequestSync.syncAll({ space: "WEB" });
    expect(callsOf("openPullRequests")).toHaveLength(0);
  });

  it("sync now's 30-second skip counts failed passes too", async () => {
    const svc = await open();
    fake.failNext("pullRequestsUpdatedSince", "unavailable");
    expect(repoOf(await svc.services.pullRequestSync.syncNow({ space: "OPS" }), "acme/ops").outcome).toBe("failed");
    tick(10_000);
    fake.calls.length = 0;
    expect(repoOf(await svc.services.pullRequestSync.syncNow({ space: "OPS" }), "acme/ops").outcome).toBe("fresh");
    expect(fake.calls).toHaveLength(0);
    tick(21_000);
    expect(repoOf(await svc.services.pullRequestSync.syncNow({ space: "OPS" }), "acme/ops").outcome).toBe("synced");
  });

  it("doesn't re-list the open PRs for a pending check older than a day", async () => {
    const svc = await open();
    fake.addPullRequest("acme/web", { title: "WEB-1", checks: "pending" });
    await svc.services.pullRequestSync.syncAll();
    tick(25 * 60 * 60_000);
    fake.calls.length = 0;
    await svc.services.pullRequestSync.syncAll();
    expect(callsOf("openPullRequests")).toHaveLength(0);
  });

  it("connecting a new token also clears the rate-limit error", async () => {
    const svc = await open();
    fake.rateLimitNext("pullRequestsUpdatedSince", new Date(Date.now() + 3600_000).toISOString());
    await svc.services.pullRequestSync.syncAll();
    expect((await status(svc, "acme/web")).last_error).toContain("rate limit");
    await svc.services.githubConnection.connect({ token: TOKEN });
    expect(await status(svc, "acme/web")).toMatchObject({ rate_limited_until: null, last_error: null });
  });
});

describe("sync status", () => {
  it("is part of the connection's status for admins only", async () => {
    const svc = await open();
    await svc.services.pullRequestSync.syncAll();
    const full = (await svc.services.githubConnection.status()) as GitHubConnectionDTO;
    expect(full.repos!.map((r) => [r.repo, r.spaces, !!r.last_synced_at, r.syncing])).toEqual([
      ["acme/ops", ["OPS"], true, false],
      ["acme/web", ["APP", "WEB"], true, false],
    ]);
    const { token } = await svc.services.tokens.createToken({ actor: "mia", kind: "human", role: "member" });
    const mia = (await svc.authenticate(token))!;
    expect(await mia.services.githubConnection.status()).toEqual({ connected: true, login: "octocat" });
    await expect(mia.services.pullRequestSync.statuses()).rejects.toMatchObject({ code: "FORBIDDEN" });
    // Any signed-in caller may sync now.
    tick(60_000);
    expect((await mia.services.pullRequestSync.syncNow()).repos.map((r) => r.outcome)).toEqual(["synced", "synced"]);
  });
});
