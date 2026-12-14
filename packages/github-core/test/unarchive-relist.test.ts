// GH-19: unarchiving a space with a repo makes the repo's next sync pass list its open PRs again,
// so an older open PR naming one of the space's tasks (not linked while the space was archived, and
// older than the cursor) links. Tasker reaches GitHub through `TaskerNeeds.spaceUnarchiveHooks`
// (RelistOnUnarchive), never by import. Runs on SQLite and, with SCAFFOLD_TEST_DATABASE_URL, Postgres.
import { randomBytes } from "node:crypto";
import { Scaffold, withNeeds } from "@scaffold/platform-core";
import { TaskerSubjectActivity, taskerModule } from "@scaffold/tasker-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GitHubApi, GitHubApiFactory } from "../src/api/github-api.port.js";
import type { PullRequestPage } from "../src/api/github-api.types.js";
import { createGitHubModule, PullRequestDetail, RelistOnUnarchive, SpaceRepoPart, type GitHubConnectionDTO } from "../src/index.js";
import { RepoSyncRepository } from "../src/entities/sync/repo-sync.repository.js";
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
let wrap: (api: GitHubApi) => GitHubApi;
beforeEach(() => {
  fake = new FakeGitHub();
  fake.validTokens = new Set([TOKEN]);
  wrap = (api) => api;
  vi.stubEnv("SCAFFOLD_SECRET_KEY", randomBytes(32).toString("base64"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(fake.now);
});

const tick = (ms: number) => vi.setSystemTime(fake.advance(ms));

/** WEB and APP share acme/web; WEB-1 and APP-1 exist; APP is archived and two passes have run, the cursor past APP-1's old PR. */
async function open(hooks = true) {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const factory: GitHubApiFactory = (token) => wrap(fake.factory(token));
  const modules = [
    withNeeds(taskerModule, { spaceParts: [new SpaceRepoPart()], detailEnrichers: [new PullRequestDetail()], spaceUnarchiveHooks: hooks ? [new RelistOnUnarchive()] : [] }),
    withNeeds(createGitHubModule({ api: factory }), { subjectActivity: new TaskerSubjectActivity() }),
  ] as const;
  const svc = await Scaffold.open({ modules, databaseUrl: db.url, actor: { id: "alice", kind: "human", display_name: "Alice" } });
  cleanups.push(() => svc.close());
  const s = svc.services;
  await s.spaces.createSpace({ name: "Website", key: "WEB" });
  await s.spaces.createSpace({ name: "Mobile", key: "APP" });
  await s.githubConnection.connect({ token: TOKEN });
  fake.addRepo("acme/web");
  await s.spaceRepos.set("WEB", { repo: "acme/web" });
  await s.spaceRepos.set("APP", { repo: "acme/web" });
  await s.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Login" }] });
  await s.taskWrites.createTasks({ space: "APP", tasks: [{ title: "App login" }] });
  // APP is archived before the old PR is first seen, so its key matches nothing.
  await s.spaces.updateSpace({ space: "APP", archived: true });
  fake.addPullRequest("acme/web", { title: "APP-1 old work", updated_at: new Date(Date.now() - 2 * DAY).toISOString() });
  await s.pullRequestSync.syncAll();
  // A newer PR moves the cursor past the old one, so incremental passes no longer read it.
  tick(60 * 60_000);
  fake.addPullRequest("acme/web", { title: "WEB-1 new work" });
  await s.pullRequestSync.syncAll();
  return svc;
}

type Svc = Awaited<ReturnType<typeof open>>;
const prsOf = async (svc: Svc, ref: string) => ((await svc.services.tasks.getTask(ref)).pull_requests ?? []).map((p) => `${p.repo}#${p.number} ${p.state}`);
const openListings = () => fake.calls.filter((c) => c.method === "openPullRequests").length;
const cursorOf = async (svc: Svc) => ((await svc.services.githubConnection.status()) as GitHubConnectionDTO).repos!.find((r) => r.repo === "acme/web")!.cursor;

describe("unarchiving a space catches up its repo's older open PRs", () => {
  it("the next pass lists the open PRs again and links the old one; the pass after doesn't", async () => {
    const svc = await open();
    expect(await prsOf(svc, "APP-1")).toEqual([]);
    const cursor = await cursorOf(svc);
    expect(cursor).not.toBeNull();

    await svc.services.spaces.updateSpace({ space: "APP", archived: false });
    tick(60_000);
    fake.calls.length = 0;
    await svc.services.pullRequestSync.syncAll();
    expect(openListings()).toBe(1);
    expect(await prsOf(svc, "APP-1")).toEqual(["acme/web#1 open"]);
    // Not a first pass: the cursor wasn't forgotten.
    expect(await cursorOf(svc)).not.toBeNull();

    tick(60_000);
    fake.calls.length = 0;
    await svc.services.pullRequestSync.syncAll();
    expect(openListings()).toBe(0);
  });

  it("without the hook (Tasker loaded without GitHub's needs), the old PR stays unlinked", async () => {
    const svc = await open(false);
    await svc.services.spaces.updateSpace({ space: "APP", archived: false });
    tick(60_000);
    fake.calls.length = 0;
    await svc.services.pullRequestSync.syncAll();
    expect(openListings()).toBe(0);
    expect(await prsOf(svc, "APP-1")).toEqual([]);
  });

  it("an unarchive while a pass runs survives the pass, so the next pass still lists the open PRs", async () => {
    const svc = await open();
    wrap = (api) => ({
      ...api,
      pullRequestsUpdatedSince: (repo, since) =>
        (async function* (): AsyncGenerator<PullRequestPage> {
          yield* api.pullRequestsUpdatedSince(repo, since);
          await svc.services.spaces.updateSpace({ space: "APP", archived: false });
        })(),
    });
    tick(60_000);
    fake.calls.length = 0;
    await svc.services.pullRequestSync.syncAll();
    expect(openListings()).toBe(0);
    wrap = (api) => api;
    tick(60_000);
    await svc.services.pullRequestSync.syncAll();
    expect(openListings()).toBe(1);
    expect(await prsOf(svc, "APP-1")).toEqual(["acme/web#1 open"]);
  });

  it("a pass works from the row as it is under its lease, so another pass ending just before can't make it drop an unarchive", async () => {
    const svc = await open();
    // A relist is pending (APP unarchived and archived again) when this pass reads the row; another
    // pass completes it (relist_open back to 0) between that read and this pass's lease.
    await svc.services.spaces.updateSpace({ space: "APP", archived: false });
    await svc.services.spaces.updateSpace({ space: "APP", archived: true });
    const lease = RepoSyncRepository.prototype.lease;
    const spy = vi.spyOn(RepoSyncRepository.prototype, "lease").mockImplementationOnce(async function (this: RepoSyncRepository, db, ...rest) {
      await db.updateTable("github_repo_sync").set({ relist_open: 0 }).execute();
      return lease.call(this, db, ...rest);
    });
    cleanups.push(() => spy.mockRestore());
    // APP is unarchived while the pass runs: that request must outlive the pass.
    wrap = (api) => ({
      ...api,
      pullRequestsUpdatedSince: (repo, since) =>
        (async function* (): AsyncGenerator<PullRequestPage> {
          yield* api.pullRequestsUpdatedSince(repo, since);
          await svc.services.spaces.updateSpace({ space: "APP", archived: false });
        })(),
    });
    tick(60_000);
    fake.calls.length = 0;
    await svc.services.pullRequestSync.syncAll();
    expect(openListings()).toBe(0);
    wrap = (api) => api;
    tick(60_000);
    await svc.services.pullRequestSync.syncAll();
    expect(openListings()).toBe(1);
    expect(await prsOf(svc, "APP-1")).toEqual(["acme/web#1 open"]);
  });

  it("archiving, or unarchiving a space without a repo, asks for nothing", async () => {
    const svc = await open();
    await svc.services.spaces.createSpace({ name: "Docs", key: "DOC" });
    await svc.services.spaces.updateSpace({ space: "DOC", archived: true });
    await svc.services.spaces.updateSpace({ space: "DOC", archived: false });
    await svc.services.spaces.updateSpace({ space: "WEB", archived: true });
    await svc.services.spaces.updateSpace({ space: "WEB", archived: false });
    // WEB's unarchive did ask (WEB has acme/web); DOC's changed nothing and didn't fail.
    tick(60_000);
    fake.calls.length = 0;
    await svc.services.pullRequestSync.syncAll();
    expect(openListings()).toBe(1);
  });
});
