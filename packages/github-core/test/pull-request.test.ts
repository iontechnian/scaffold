// GH-5 (docs/suite/github.md §5, decisions.md D65, D68): pull requests cached from GitHub, their links
// to tasks (auto from refs, manual by hand, tombstones, dropped and revived auto links), activity in
// the linked tasks' histories, get_task's `pull_requests`, summaries' `pr_summary` and `github-pr://`.
import { randomBytes } from "node:crypto";
import { Scaffold, withNeeds } from "@scaffold/platform-core";
import { sql } from "kysely";
import { TaskerSubjectActivity, taskerModule } from "@scaffold/tasker-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createGitHubModule, PullRequestDetail, PullRequestSummary, SpaceRepoPart, type GitHubPullRequest } from "../src/index.js";
import { FakeGitHub } from "./fake-github.js";
import { freshDatabase, testDialect } from "../../tasker-core/test/db.js";
import { SpaceRepoRepository } from "../src/entities/space-repo/space-repo.repository.js";

const TOKEN = "github_pat_11AAAAAAA0secretvalue9fQ2";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  while (cleanups.length) await cleanups.pop()!();
});

let fake: FakeGitHub;
beforeEach(() => {
  fake = new FakeGitHub();
  fake.validTokens = new Set([TOKEN]);
  vi.stubEnv("SCAFFOLD_SECRET_KEY", randomBytes(32).toString("base64"));
});

/** Tasker's subject activity, with a hook a test sets to pause a write's transaction where it logs. */
class PausableSubjectActivity extends TaskerSubjectActivity {
  onColumns?: (db: AnyDb) => Promise<void>;
  override async columns(...args: Parameters<TaskerSubjectActivity["columns"]>) {
    await this.onColumns?.(args[0]);
    return super.columns(...args);
  }
}

type AnyDb = Parameters<TaskerSubjectActivity["columns"]>[0];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The Postgres backend a connection or transaction runs on; undefined on SQLite. */
const backendPid = async (db: AnyDb) => (testDialect === "postgres" ? (await sql<{ pid: number }>`select pg_backend_pid() as pid`.execute(db)).rows[0]!.pid : undefined);

/**
 * Waits until another connection is waiting on a lock that backend `pid` holds: on Postgres, the
 * deterministic sign that a write has reached a locked row. On SQLite (no pid), where one connection
 * runs at a time and the other one is already queued, it returns at once.
 */
async function lockWaitOn(db: AnyDb, pid: number | undefined) {
  if (pid === undefined) return;
  for (const deadline = Date.now() + 4000; Date.now() < deadline; await sleep(10)) {
    const { rows } = await sql<{ n: number }>`select count(*)::int as n from pg_stat_activity where ${pid} = any(pg_blocking_pids(pid))`.execute(db);
    if (rows[0]!.n > 0) return;
  }
  throw new Error(`No connection waited on a lock of backend ${pid}.`);
}

/**
 * Opened as the server composes it. WEB and APP share acme/web (D64); OPS has acme/ops. WEB-1..3,
 * APP-1 and OPS-1 exist.
 */
async function open(subjectActivity = new TaskerSubjectActivity()) {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const modules = [
    withNeeds(taskerModule, { spaceParts: [new SpaceRepoPart()], detailEnrichers: [new PullRequestDetail()], summaryEnrichers: [new PullRequestSummary()] }),
    withNeeds(createGitHubModule({ api: fake.factory }), { subjectActivity }),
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
  await s.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Login" }, { title: "Signup" }, { title: "Logout" }] });
  await s.taskWrites.createTasks({ space: "APP", tasks: [{ title: "App login" }] });
  await s.taskWrites.createTasks({ space: "OPS", tasks: [{ title: "Deploy" }] });
  return svc;
}

type Svc = Awaited<ReturnType<typeof open>>;
const prsOf = async (svc: Svc, ref: string) => (await svc.services.tasks.getTask(ref)).pull_requests;
const history = async (svc: Svc, ref: string) => (await svc.services.tasks.getTask(ref)).recent_activity.filter((e) => e.action.startsWith("github_pr")).map((e) => e.summary);
const upsert = (svc: Svc, pr: GitHubPullRequest) => svc.services.pullRequests.upsertFromGitHub(pr);

describe("PullRequestService.upsertFromGitHub", () => {
  it("caches a PR and links the tasks its branch, title and body name, once per linked task in each history", async () => {
    const svc = await open();
    const pr = fake.addPullRequest("acme/web", { title: "WEB-1: Login, and APP-1", head_branch: "WEB-1-login", body: "Builds on WEB-3.\n\nCloses WEB-2" });
    const { pull_request, changed } = await upsert(svc, pr);
    expect(changed).toBe(true);
    expect(pull_request).toMatchObject({ id: expect.stringMatching(/^ghp_/), uri: "github-pr://acme/web/1", repo: "acme/web", number: 1, state: "open", draft: false });

    expect(await prsOf(svc, "WEB-1")).toEqual([
      {
        uri: "github-pr://acme/web/1",
        repo: "acme/web",
        number: 1,
        url: "https://github.com/acme/web/pull/1",
        title: "WEB-1: Login, and APP-1",
        state: "open",
        draft: false,
        review_decision: null,
        checks: null,
        head_branch: "WEB-1-login",
        base_branch: "main",
        author: "octocat",
        merged_at: null,
        updated_at: pr.updated_at,
        linked: "auto",
      },
    ]);
    expect(await prsOf(svc, "APP-1")).toHaveLength(1);
    expect(await prsOf(svc, "WEB-2")).toHaveLength(1);
    // Mentioned in passing in the body: not linked.
    expect(await prsOf(svc, "WEB-3")).toBeUndefined();

    expect(await history(svc, "WEB-1")).toEqual(["PR #1 linked to WEB-1 by its branch name"]);
    expect(await history(svc, "APP-1")).toEqual(["PR #1 linked to APP-1 by its title"]);
    expect(await history(svc, "WEB-2")).toEqual(["PR #1 linked to WEB-2 by its description"]);
    const entry = (await svc.services.tasks.getTask("WEB-1")).recent_activity.find((e) => e.action === "github_pr_linked")!;
    expect(entry.subject).toMatch(/^task:\/\/tsk_/);
    expect(entry.changes).toEqual({ pull_request: [null, `github-pr://${pull_request.id}`] });
  });

  it("changes nothing when the same PR comes again", async () => {
    const svc = await open();
    const pr = fake.addPullRequest("acme/web", { title: "WEB-1: Login" });
    const first = await upsert(svc, pr);
    const second = await upsert(svc, pr);
    expect(second).toEqual({ ...first, changed: false });
    expect(await history(svc, "WEB-1")).toHaveLength(1);
  });

  it("ignores the keys of archived spaces and of spaces with another repo, and refs to no task", async () => {
    const svc = await open();
    await svc.services.spaces.updateSpace({ space: "APP", archived: true });
    await upsert(svc, fake.addPullRequest("acme/web", { title: "APP-1, OPS-1, WEB-99 and WEB-1" }));
    expect(await prsOf(svc, "APP-1")).toBeUndefined();
    expect(await prsOf(svc, "OPS-1")).toBeUndefined();
    expect(await prsOf(svc, "WEB-1")).toHaveLength(1);
  });

  it("drops an auto link whose ref leaves the PR, and makes it live again when it returns", async () => {
    const svc = await open();
    fake.addPullRequest("acme/web", { title: "WEB-1: Login" });
    await upsert(svc, fake.updatePullRequest("acme/web", 1, {}));
    await upsert(svc, fake.updatePullRequest("acme/web", 1, { title: "WEB-2: Signup" }));
    expect(await prsOf(svc, "WEB-1")).toBeUndefined();
    expect(await prsOf(svc, "WEB-2")).toHaveLength(1);
    await upsert(svc, fake.updatePullRequest("acme/web", 1, { title: "WEB-2 and WEB-1" }));
    expect((await prsOf(svc, "WEB-1"))?.[0]?.linked).toBe("auto");
    expect(await history(svc, "WEB-1")).toEqual([
      "PR #1 linked to WEB-1 by its title",
      "PR #1 unlinked from WEB-1: its branch name, title and description no longer name it",
      "PR #1 linked to WEB-1 by its title",
    ]);
  });

  it("keeps auto links as they are when their space is archived or loses the repo, since the PR's text didn't change", async () => {
    const svc = await open();
    await upsert(svc, fake.addPullRequest("acme/web", { title: "WEB-1 and APP-1" }));
    await svc.services.spaces.updateSpace({ space: "APP", archived: true });
    await svc.services.spaceRepos.clear("WEB");
    await upsert(svc, fake.updatePullRequest("acme/web", 1, { title: "WEB-1 and APP-1, renamed" }));
    expect(await prsOf(svc, "WEB-1")).toHaveLength(1);
    expect(await prsOf(svc, "APP-1")).toHaveLength(1);
    expect(await history(svc, "WEB-1")).toEqual(["PR #1 linked to WEB-1 by its title"]);
  });

  it("leaves the cache alone for an older snapshot than the one it has, so nothing reverts", async () => {
    const svc = await open();
    const old = fake.addPullRequest("acme/web", { title: "WEB-1: Login" });
    await upsert(svc, old);
    fake.advance(60_000);
    await upsert(svc, fake.updatePullRequest("acme/web", 1, { state: "merged" }));
    const late = await upsert(svc, old);
    expect(late.changed).toBe(false);
    expect(late.pull_request.state).toBe("merged");
    expect(await history(svc, "WEB-1")).toEqual(["PR #1 linked to WEB-1 by its title", "PR #1 merged"]);
  });

  it("logs the cache's own changes under the PR, except title, review and checks (D65 (4))", async () => {
    const svc = await open();
    const { pull_request } = await upsert(svc, fake.addPullRequest("acme/web", { title: "Cleanup" }));
    await upsert(svc, fake.updatePullRequest("acme/web", 1, { title: "Cleanup, renamed", checks: "passing", review_decision: "approved" }));
    await upsert(svc, fake.updatePullRequest("acme/web", 1, { base_branch: "release" }));
    const entries = (await svc.services.activity.getActivity({ subject: `github-pr://${pull_request.id}` })).entries;
    expect(entries.map((e) => e.summary).sort()).toEqual(['PR acme/web#1 ("Cleanup") cached from GitHub', "PR acme/web#1 updated from GitHub: base branch"]);
    expect(entries.find((e) => e.action === "github_pr_updated")?.changes).toEqual({ base_branch: ["main", "release"] });
  });

  it("logs state transitions in every linked task's history, but not title, review or checks changes", async () => {
    const svc = await open();
    await upsert(svc, fake.addPullRequest("acme/web", { title: "WEB-1 and APP-1", draft: true }));
    await upsert(svc, fake.updatePullRequest("acme/web", 1, { review_decision: "approved", checks: "passing" }));
    await upsert(svc, fake.updatePullRequest("acme/web", 1, { draft: false }));
    await upsert(svc, fake.updatePullRequest("acme/web", 1, { state: "closed" }));
    await upsert(svc, fake.updatePullRequest("acme/web", 1, { state: "open" }));
    await upsert(svc, fake.updatePullRequest("acme/web", 1, { state: "merged" }));
    const expected = ["PR #1 is ready for review", "PR #1 closed without merging", "PR #1 reopened", "PR #1 merged"];
    expect(await history(svc, "WEB-1")).toEqual(["PR #1 linked to WEB-1 by its title", ...expected]);
    expect(await history(svc, "APP-1")).toEqual(["PR #1 linked to APP-1 by its title", ...expected]);
    expect((await prsOf(svc, "WEB-1"))?.[0]).toMatchObject({ state: "merged", review_decision: "approved", checks: "passing", merged_at: expect.any(String) });
  });
});

describe("PullRequestService.link and unlink", () => {
  it("links a PR by number, URL or owner/repo#N, fetching it once, and leaves one already linked alone", async () => {
    const svc = await open();
    fake.addPullRequest("acme/web", { title: "Unrelated cleanup" });
    fake.addPullRequest("acme/web", { title: "Another" });
    const linked = await svc.services.pullRequests.link({ task: "WEB-3", pull_request: "1" });
    expect(linked).toMatchObject({ task: "WEB-3", pull_request: { number: 1, linked: "manual" } });
    expect(fake.calls.at(-1)).toEqual({ method: "pullRequest", args: [{ owner: "acme", name: "web" }, 1] });
    await svc.services.pullRequests.link({ task: "task://WEB-3", pull_request: "https://github.com/acme/web/pull/2/files" });
    await svc.services.pullRequests.link({ task: "WEB-3", pull_request: "acme/web#1" });
    expect((await prsOf(svc, "WEB-3"))?.map((p) => p.number)).toEqual([1, 2]);
    expect(await history(svc, "WEB-3")).toEqual(["Alice linked PR #1 to WEB-3", "Alice linked PR #2 to WEB-3"]);
    expect(await svc.services.pullRequests.forTask("WEB-3")).toEqual(await prsOf(svc, "WEB-3"));
  });

  it("turns an auto link into a manual one when it is linked by hand, so sync no longer drops it", async () => {
    const svc = await open();
    await upsert(svc, fake.addPullRequest("acme/web", { title: "WEB-1: Login" }));
    expect((await svc.services.pullRequests.link({ task: "WEB-1", pull_request: "1" })).pull_request.linked).toBe("manual");
    await upsert(svc, fake.updatePullRequest("acme/web", 1, { title: "Login" }));
    expect((await prsOf(svc, "WEB-1"))?.[0]?.linked).toBe("manual");
    expect(await history(svc, "WEB-1")).toEqual(["PR #1 linked to WEB-1 by its title", "Alice linked PR #1 to WEB-1 by hand (it was linked automatically)"]);
    // Linking it by hand again changes nothing.
    await svc.services.pullRequests.link({ task: "WEB-1", pull_request: "1" });
    expect(await history(svc, "WEB-1")).toHaveLength(2);
  });

  it("logs one entry when the PR linked by hand also names the task, or had been dropped", async () => {
    const svc = await open();
    fake.addPullRequest("acme/web", { title: "WEB-1: Login" });
    await svc.services.pullRequests.link({ task: "WEB-1", pull_request: "1" });
    expect(await history(svc, "WEB-1")).toEqual(["Alice linked PR #1 to WEB-1"]);
    expect((await prsOf(svc, "WEB-1"))?.[0]?.linked).toBe("manual");
  });

  it("refuses a PR of another repo, an unknown PR, and a task whose space has no repo", async () => {
    const svc = await open();
    fake.addPullRequest("acme/ops", { title: "Ops" });
    await expect(svc.services.pullRequests.link({ task: "WEB-1", pull_request: "acme/ops#1" })).rejects.toMatchObject({ code: "VALIDATION", message: "acme/ops#1 isn't in WEB's repository acme/web." });
    await expect(svc.services.pullRequests.link({ task: "WEB-1", pull_request: "7" })).rejects.toMatchObject({ code: "NOT_FOUND", hint: expect.stringContaining("WEB's repo is acme/web") });
    await expect(svc.services.pullRequests.link({ task: "WEB-1", pull_request: "seven" })).rejects.toMatchObject({ code: "VALIDATION", hint: expect.stringContaining("owner/repo#42") });
    await svc.services.spaceRepos.clear("OPS");
    await expect(svc.services.pullRequests.link({ task: "OPS-1", pull_request: "1" })).rejects.toMatchObject({ code: "VALIDATION", hint: expect.stringContaining("github repo set OPS") });
  });

  it("refuses the link when the space's repo is cleared or changed while GitHub is asked, and writes no link (GH-15)", async () => {
    const svc = await open();
    fake.addPullRequest("acme/web", { title: "Login" });
    const fetch = fake.pullRequest.bind(fake);
    /** Links with `during` (an admin's change) run inside GitHub's fetch, and returns the refusal; the fake's own fetch is put back either way. */
    const linkDuringFetch = async (task: string, during: () => Promise<unknown>, pull_request = "1") => {
      let ran = false;
      fake.pullRequest = async (repo, number) => {
        ran = true;
        await during();
        return fetch(repo, number);
      };
      let error: unknown;
      try {
        await svc.services.pullRequests.link({ task, pull_request });
      } catch (err) {
        error = err;
      } finally {
        fake.pullRequest = fetch;
      }
      // After `link`'s own error is caught, so a refusal before the fetch shows as itself.
      if (!ran) throw error ?? new Error("link never fetched the pull request");
      expect(error).toBeDefined();
      return error;
    };
    const linkRows = async () => (await svc.db.selectFrom("github_task_pull_requests").selectAll().execute()).length;

    expect(await linkDuringFetch("WEB-1", () => svc.services.spaceRepos.clear("WEB"))).toMatchObject({ code: "VALIDATION", message: expect.stringContaining("has no GitHub repository"), hint: expect.stringContaining("github repo set WEB") });

    await svc.services.spaceRepos.set("WEB", { repo: "acme/web" });
    expect(await linkDuringFetch("WEB-2", () => svc.services.spaceRepos.set("WEB", { repo: "acme/ops" }))).toMatchObject({ code: "VALIDATION", message: "acme/web#1 isn't in WEB's repository acme/ops.", hint: expect.stringContaining("give a PR of acme/ops") });

    // A PR GitHub doesn't have: the hint names the repo the space has now.
    expect(await linkDuringFetch("WEB-3", () => svc.services.spaceRepos.set("WEB", { repo: "acme/web" }), "7")).toMatchObject({ code: "NOT_FOUND", hint: expect.stringContaining("WEB's repo is acme/web") });
    await svc.services.spaceRepos.set("WEB", { repo: "acme/ops" });
    // ...and the no-repo refusal when it was cleared.
    expect(await linkDuringFetch("WEB-3", () => svc.services.spaceRepos.clear("WEB"), "7")).toMatchObject({ code: "VALIDATION", hint: expect.stringContaining("github repo set WEB") });

    expect(await linkRows()).toBe(0);
    for (const ref of ["WEB-1", "WEB-2", "WEB-3"]) {
      expect(await prsOf(svc, ref)).toBeUndefined();
      expect(await history(svc, ref)).toEqual([]);
    }
  });

  it("holds the space's repo row until the link commits, so a clear started meanwhile waits for it (GH-16)", async () => {
    const activity = new PausableSubjectActivity();
    const svc = await open(activity);
    fake.addPullRequest("acme/web", { title: "Login" });
    // Checks the lock on Postgres only: SQLite's one connection already makes the clear wait.
    // Pause the link inside its transaction, after the lock, at its first activity entry.
    let release!: () => void;
    const paused = new Promise<number | undefined>((reached) => {
      activity.onColumns = async (trx) => {
        activity.onColumns = undefined;
        reached(await backendPid(trx));
        await new Promise<void>((r) => (release = r));
      };
    });
    const order: string[] = [];
    const linking = svc.services.pullRequests.link({ task: "WEB-1", pull_request: "1" }).then(() => order.push("link"));
    const linkPid = await paused;
    const clearing = svc.services.spaceRepos.clear("WEB").then(() => order.push("clear"));
    let whilePaused: string[];
    try {
      await lockWaitOn(svc.db, linkPid);
      whilePaused = [...order];
    } finally {
      release();
    }
    await Promise.all([linking, clearing]);
    expect(whilePaused).toEqual([]);
    expect(order).toEqual(["link", "clear"]);
  });

  /** Runs `write` in a transaction on another connection and holds it uncommitted until `commit()`. */
  async function holdWrite(svc: Svc, write: (trx: AnyDb) => Promise<unknown>) {
    let commit!: () => void;
    let started!: (pid: number | undefined) => void;
    const ready = new Promise<number | undefined>((r) => (started = r));
    const done = svc.db.transaction().execute(async (trx) => {
      await write(trx);
      started(await backendPid(trx));
      await new Promise<void>((r) => (commit = r));
    });
    const pid = await Promise.race([ready, done.then(() => undefined)]);
    return {
      pid,
      commit: async () => {
        commit();
        await done;
      },
    };
  }

  const repoRow = async (svc: Svc, key: string) => {
    const space = await svc.db.selectFrom("spaces").select("id").where("key", "=", key).executeTakeFirstOrThrow();
    return svc.db.selectFrom("github_space_repos").selectAll().where("space_id", "=", space.id).executeTakeFirstOrThrow();
  };

  it("refuses the link when a clear holding the repo row commits before the link's lock gets it, and writes no link (GH-16)", async () => {
    const svc = await open();
    fake.addPullRequest("acme/web", { title: "Login" });
    const row = await repoRow(svc, "WEB");
    // A clear on another connection that has deleted the row but not committed yet.
    const clear = await holdWrite(svc, (trx) => trx.deleteFrom("github_space_repos").where("space_id", "=", row.space_id).execute());
    // Postgres: the link reads the old row, fetches, then waits on the lock until the clear commits.
    // SQLite: one connection at a time, so the link waits for the clear before it reads.
    const linking = svc.services.pullRequests.link({ task: "WEB-1", pull_request: "1" }).catch((err: unknown) => err);
    try {
      await lockWaitOn(svc.db, clear.pid);
    } finally {
      await clear.commit();
    }
    expect(await linking).toMatchObject({ code: "VALIDATION", message: expect.stringContaining("has no GitHub repository") });
    expect(await svc.db.selectFrom("github_task_pull_requests").selectAll().execute()).toEqual([]);
    expect(await prsOf(svc, "WEB-1")).toBeUndefined();
  });

  it("links when the repo row is replaced by the same repo while the lock waits, running the transaction again so every lock is taken in space id order (GH-16, GH-17)", async () => {
    const svc = await open();
    fake.addPullRequest("acme/web", { title: "Login" });
    const row = await repoRow(svc, "WEB");
    const locks = vi.spyOn(SpaceRepoRepository.prototype, "lock");
    // A clear and a set of the same repo, uncommitted: the link's first lock waits on the old row.
    const replace = await holdWrite(svc, async (trx) => {
      await trx.deleteFrom("github_space_repos").where("space_id", "=", row.space_id).execute();
      await trx.insertInto("github_space_repos").values(row).execute();
    });
    const linking = svc.services.pullRequests.link({ task: "WEB-1", pull_request: "1" });
    try {
      await lockWaitOn(svc.db, replace.pid);
    } finally {
      await replace.commit();
    }
    expect(await linking).toMatchObject({ task: "WEB-1", pull_request: { number: 1 } });
    expect((await prsOf(svc, "WEB-1"))?.map((p) => p.number)).toEqual([1]);
    // On Postgres the first lock of WEB's row missed the deleted row and the second took the new one; SQLite ran the replace first.
    expect(locks.mock.calls.filter(([, spaceId]) => spaceId === row.space_id)).toHaveLength(testDialect === "postgres" ? 2 : 1);
    // The second was in a new transaction: no transaction locked a row after a higher space id's, or
    // locked one twice, which could deadlock with a sync upsert taking the new row first.
    const byTrx = new Map<unknown, string[]>();
    for (const [trx, spaceId] of locks.mock.calls) byTrx.set(trx, [...(byTrx.get(trx) ?? []), spaceId]);
    for (const ids of byTrx.values()) expect(ids).toEqual([...new Set(ids)].sort());
  });

  it("runs the link's transaction again when its lock misses but the space has the repo, and refuses with CONFLICT after three misses (GH-16, GH-17)", async () => {
    const svc = await open();
    fake.addPullRequest("acme/web", { title: "Login" });
    const web = (await repoRow(svc, "WEB")).space_id;
    // WEB's next `misses` locks miss; APP's (it shares the repo) are left alone.
    let misses = 1;
    const lock = SpaceRepoRepository.prototype.lock;
    const locks = vi.spyOn(SpaceRepoRepository.prototype, "lock").mockImplementation(function (this: SpaceRepoRepository, db, spaceId, repoId) {
      if (spaceId === web && misses > 0) {
        misses--;
        return Promise.resolve(false);
      }
      return lock.call(this, db, spaceId, repoId);
    });
    const webLocks = () => locks.mock.calls.filter(([, spaceId]) => spaceId === web).length;
    await svc.services.pullRequests.link({ task: "WEB-1", pull_request: "1" });
    expect(webLocks()).toBe(2);
    expect((await prsOf(svc, "WEB-1"))?.map((p) => p.number)).toEqual([1]);

    // Each try is its own transaction.
    expect(new Set(locks.mock.calls.filter(([, spaceId]) => spaceId === web).map(([trx]) => trx)).size).toBe(2);

    locks.mockClear();
    misses = 3;
    const error = await svc.services.pullRequests.link({ task: "WEB-2", pull_request: "1" }).catch((err: unknown) => err);
    expect(error).toMatchObject({ code: "CONFLICT", message: "WEB's GitHub repo kept changing while WEB-2 was being linked.", hint: "Link the pull request again." });
    expect(webLocks()).toBe(3);
    expect(await prsOf(svc, "WEB-2")).toBeUndefined();
  });

  /** A clear of `key`'s repo on another connection, deleted but not committed until `commit()`. */
  const holdClear = async (svc: Svc, key: string) => {
    const row = await repoRow(svc, key);
    return holdWrite(svc, (trx) => trx.deleteFrom("github_space_repos").where("space_id", "=", row.space_id).execute());
  };

  it("writes no auto link into a space sharing the repo whose repo is cleared while the link waits on its row (GH-17)", async () => {
    const svc = await open();
    fake.addPullRequest("acme/web", { title: "APP-1: x" });
    // Postgres: the link reads APP among the spaces of acme/web, then waits on APP's row until the
    // clear commits, and its lock misses. SQLite: the link waits for the clear before it reads.
    const clear = await holdClear(svc, "APP");
    const linking = svc.services.pullRequests.link({ task: "WEB-1", pull_request: "1" });
    try {
      await lockWaitOn(svc.db, clear.pid);
    } finally {
      await clear.commit();
    }
    expect(await linking).toMatchObject({ task: "WEB-1", pull_request: { number: 1 } });
    expect((await prsOf(svc, "WEB-1"))?.map((p) => p.number)).toEqual([1]);
    expect(await prsOf(svc, "APP-1")).toBeUndefined();
    expect(await svc.db.selectFrom("github_task_pull_requests").select("source").execute()).toEqual([{ source: "manual" }]);
  });

  it("writes no auto link into a space whose repo is cleared while a sync upsert waits on its row (GH-17)", async () => {
    const svc = await open();
    const pr = fake.addPullRequest("acme/web", { title: "APP-1 and WEB-1" });
    const clear = await holdClear(svc, "APP");
    const upserting = upsert(svc, pr);
    try {
      await lockWaitOn(svc.db, clear.pid);
    } finally {
      await clear.commit();
    }
    expect(await upserting).toMatchObject({ changed: true });
    expect((await prsOf(svc, "WEB-1"))?.map((p) => p.number)).toEqual([1]);
    expect(await prsOf(svc, "APP-1")).toBeUndefined();
  });

  it("holds the rows of every space sharing the repo until a sync upsert commits, so a clear of one waits for it (GH-17)", async () => {
    const activity = new PausableSubjectActivity();
    const svc = await open(activity);
    const pr = fake.addPullRequest("acme/web", { title: "APP-1: x" });
    // Pause the upsert inside its transaction, after the locks, at APP-1's auto link entry.
    let release!: () => void;
    const paused = new Promise<number | undefined>((reached) => {
      activity.onColumns = async (trx) => {
        activity.onColumns = undefined;
        reached(await backendPid(trx));
        await new Promise<void>((r) => (release = r));
      };
    });
    const order: string[] = [];
    const upserting = upsert(svc, pr).then(() => order.push("upsert"));
    const upsertPid = await paused;
    const clearing = svc.services.spaceRepos.clear("APP").then(() => order.push("clear"));
    let whilePaused: string[];
    try {
      await lockWaitOn(svc.db, upsertPid);
      whilePaused = [...order];
    } finally {
      release();
    }
    await Promise.all([upserting, clearing]);
    expect(whilePaused).toEqual([]);
    expect(order).toEqual(["upsert", "clear"]);
    // The link was made while APP had the repo; clearing it afterwards leaves it be.
    expect((await prsOf(svc, "APP-1"))?.map((p) => p.number)).toEqual([1]);
  });

  it("answers an upsert that would change nothing from reads, without locking the spaces' rows (GH-17)", async () => {
    const svc = await open();
    const pr = fake.addPullRequest("acme/web", { title: "WEB-1: x" });
    await upsert(svc, pr);
    const locks = vi.spyOn(SpaceRepoRepository.prototype, "lock");
    expect(await upsert(svc, pr)).toMatchObject({ changed: false, pull_request: { number: 1 } });
    expect(locks).not.toHaveBeenCalled();
    // A title change, even one that writes no entry, and an auto link to make both take the locks.
    const renamed = fake.updatePullRequest("acme/web", 1, { title: "WEB-1: y" });
    expect(await upsert(svc, renamed)).toMatchObject({ changed: true });
    expect(locks).toHaveBeenCalled();
    locks.mockClear();
    await svc.db.deleteFrom("github_task_pull_requests").execute();
    expect(await upsert(svc, renamed)).toMatchObject({ changed: true });
    expect(locks).toHaveBeenCalled();
    expect((await prsOf(svc, "WEB-1"))?.map((p) => p.number)).toEqual([1]);
  });

  it("locks the rows of the spaces sharing a repo in space id order, so links into both spaces at once both succeed (GH-17)", async () => {
    const svc = await open();
    fake.addPullRequest("acme/web", { title: "Login" });
    const locks = vi.spyOn(SpaceRepoRepository.prototype, "lock");
    const ids = [(await repoRow(svc, "WEB")).space_id, (await repoRow(svc, "APP")).space_id].sort();
    const results = await Promise.all([
      svc.services.pullRequests.link({ task: "WEB-1", pull_request: "1" }),
      svc.services.pullRequests.link({ task: "APP-1", pull_request: "1" }),
    ]);
    expect(results.map((r) => r.task)).toEqual(["WEB-1", "APP-1"]);
    // Each link's transaction took both rows in id order (on Postgres the two transactions' calls interleave).
    const byTrx = new Map<unknown, string[]>();
    for (const [trx, spaceId] of locks.mock.calls) byTrx.set(trx, [...(byTrx.get(trx) ?? []), spaceId]);
    expect([...byTrx.values()]).toEqual([ids, ids]);
    expect((await prsOf(svc, "APP-1"))?.map((p) => p.number)).toEqual([1]);
  });

  it("unlinks into a tombstone sync doesn't re-link, which linking by hand clears", async () => {
    const svc = await open();
    await upsert(svc, fake.addPullRequest("acme/web", { title: "WEB-1: Login" }));
    const { unlinked } = await svc.services.pullRequests.unlink({ task: "WEB-1", pull_request: "#1" });
    expect(unlinked).toMatchObject({ number: 1, linked: "auto" });
    expect(await prsOf(svc, "WEB-1")).toBeUndefined();
    await upsert(svc, fake.updatePullRequest("acme/web", 1, { title: "WEB-1: Login, again" }));
    expect(await prsOf(svc, "WEB-1")).toBeUndefined();
    await expect(svc.services.pullRequests.unlink({ task: "WEB-1", pull_request: "1" })).rejects.toMatchObject({ code: "NOT_FOUND", hint: expect.stringContaining("pull_requests") });

    await svc.services.pullRequests.link({ task: "WEB-1", pull_request: "1" });
    expect((await prsOf(svc, "WEB-1"))?.[0]?.linked).toBe("manual");
    // A manual link stays when the ref leaves the PR.
    await upsert(svc, fake.updatePullRequest("acme/web", 1, { title: "Login" }));
    expect((await prsOf(svc, "WEB-1"))?.[0]?.linked).toBe("manual");
    expect(await history(svc, "WEB-1")).toEqual(["PR #1 linked to WEB-1 by its title", "Alice unlinked PR #1 from WEB-1", "Alice linked PR #1 to WEB-1"]);
  });

  it("works on PRs a task shares with another space's task (one PR, two tasks)", async () => {
    const svc = await open();
    await upsert(svc, fake.addPullRequest("acme/web", { title: "WEB-1 and APP-1" }));
    await svc.services.pullRequests.unlink({ task: "APP-1", pull_request: "acme/web#1" });
    expect(await prsOf(svc, "APP-1")).toBeUndefined();
    expect(await prsOf(svc, "WEB-1")).toHaveLength(1);
  });
});

describe("pull requests on task summaries", () => {
  it("adds pr_summary from the most active live PR, and nothing for a task without one", async () => {
    const svc = await open();
    await upsert(svc, fake.addPullRequest("acme/web", { title: "WEB-1 part 1", state: "merged", merged_at: "2026-12-01T00:00:00Z", checks: "passing" }));
    await upsert(svc, fake.addPullRequest("acme/web", { title: "WEB-1 part 2", draft: true, checks: "failing" }));
    await upsert(svc, fake.addPullRequest("acme/web", { title: "WEB-2", checks: "pending" }));
    const { tasks } = await svc.services.tasks.queryTasks({ space: "WEB" });
    const byRef = new Map(tasks.map((t) => [t.ref, t.pr_summary]));
    expect(byRef.get("WEB-1")).toEqual({ count: 2, state: "draft", checks: "failing" });
    expect(byRef.get("WEB-2")).toEqual({ count: 1, state: "open", checks: "pending" });
    expect(tasks.find((t) => t.ref === "WEB-3")).not.toHaveProperty("pr_summary");
  });
});

describe("github-pr:// links", () => {
  it("resolves cached PRs in both forms, and misses an uncached one", async () => {
    const svc = await open();
    const { pull_request } = await upsert(svc, fake.addPullRequest("acme/web", { title: "Login", state: "merged" }));
    const links = svc.services.links;
    const d = await links.describe(["github-pr://Acme/Web/1", `github-pr://${pull_request.id}`, "github-pr://acme/web/2"]);
    expect(d.get("github-pr://Acme/Web/1")).toMatchObject({ exists: true, kind: "pull_request", title: "#1 Login (merged)", stable: `github-pr://${pull_request.id}`, readable: "github-pr://acme/web/1" });
    expect(d.get(`github-pr://${pull_request.id}`)).toMatchObject({ exists: true, readable: "github-pr://acme/web/1" });
    expect(d.get("github-pr://acme/web/2")).toMatchObject({ exists: false });
    await expect(links.normalize(["github-pr://acme/web/2"], "stable")).rejects.toMatchObject({ code: "NOT_FOUND", hint: expect.stringContaining("link_pull_request") });
    expect(() => links.parse("github-pr://acme/web")).toThrow(expect.objectContaining({ code: "VALIDATION", hint: expect.stringContaining("https://") }));
  });
});
