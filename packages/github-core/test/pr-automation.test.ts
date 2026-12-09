// GH-8 (docs/suite/github.md §7, decisions.md D67): the PR automation. Two process settings, off by
// default, run level-triggered (links whose current value differs from acted_state) as the shared
// `github` persona, under the evidence gate, never backwards, started by the adapters with their handle.
import { randomBytes } from "node:crypto";
import { Scaffold, withNeeds } from "@scaffold/platform-core";
import { TaskerSubjectActivity, taskerModule } from "@scaffold/tasker-core";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { m0005_acted_state } from "../src/db/migrations/0005_acted_state.js";
import { AutomationRepository } from "../src/entities/automation/automation.repository.js";
import { createGitHubModule, GITHUB_PROCESS_SETTINGS, PullRequestDetail, runPrAutomation, type GitHubPullRequest } from "../src/index.js";
import { FakeGitHub } from "./fake-github.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const TOKEN = "github_pat_11AAAAAAA0secretvalue9fQ2";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  while (cleanups.length) await cleanups.pop()!();
});

let fake: FakeGitHub;
beforeEach(() => {
  fake = new FakeGitHub();
  fake.validTokens = new Set([TOKEN]);
  vi.stubEnv("SCAFFOLD_SECRET_KEY", randomBytes(32).toString("base64"));
});

/** Opened as the server composes it, as the server's own actor. WEB has acme/web; WEB-1..3 exist, in To Do. */
async function open() {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const modules = [
    withNeeds(taskerModule, { detailEnrichers: [new PullRequestDetail()], processSettings: GITHUB_PROCESS_SETTINGS }),
    withNeeds(createGitHubModule({ api: fake.factory }), { subjectActivity: new TaskerSubjectActivity() }),
  ] as const;
  const svc = await Scaffold.open({ modules, databaseUrl: db.url, actor: { id: "server", kind: "human", display_name: "Server" } });
  cleanups.push(() => svc.close());
  const s = svc.services;
  await s.spaces.createSpace({ name: "Website", key: "WEB" });
  await s.githubConnection.connect({ token: TOKEN });
  fake.addRepo("acme/web");
  await s.spaceRepos.set("WEB", { repo: "acme/web" });
  await s.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Login" }, { title: "Signup" }, { title: "Logout" }] });
  return svc;
}

type Svc = Awaited<ReturnType<typeof open>>;
const upsert = (svc: Svc, pr: GitHubPullRequest) => svc.services.pullRequests.upsertFromGitHub(pr);
const set = (svc: Svc, name: "pr_opened_moves_to_review" | "pr_merged_moves_to_done" | "evidence_required_for_review", value: boolean) =>
  svc.services.processSettings.setProcessSetting({ space: "WEB", name, value });
const category = async (svc: Svc, ref: string) => (await svc.services.tasks.getTask(ref)).status_category;
const comments = async (svc: Svc, ref: string) => (await svc.services.tasks.getTask(ref)).comments.map((c) => c.body);
/** A PR in acme/web naming `ref` in its branch. */
const pr = (ref: string, extra: Partial<GitHubPullRequest> = {}) => fake.addPullRequest("acme/web", { title: "Work", head_branch: `${ref}-work`, ...extra });
const update = (number: number, changes: Partial<GitHubPullRequest>) => {
  fake.advance(1000);
  return fake.updatePullRequest("acme/web", number, changes);
};

describe("the PR automation, settings off", () => {
  it("acts on nothing but marks links handled, so turning a setting on doesn't act on old links", async () => {
    const svc = await open();
    await upsert(svc, pr("WEB-1"));
    expect(await runPrAutomation(svc)).toEqual({ handled: 1, moved: [], comments: 0, refused: [], pending: [] });
    expect(await category(svc, "WEB-1")).toBe("todo");

    await set(svc, "pr_opened_moves_to_review", true);
    expect(await runPrAutomation(svc)).toMatchObject({ handled: 0, moved: [] });
    expect(await category(svc, "WEB-1")).toBe("todo");

    // What happens afterwards is acted on: a new PR for WEB-2.
    await upsert(svc, pr("WEB-2"));
    expect((await runPrAutomation(svc)).moved).toEqual([{ task: "WEB-2", to: "review" }]);
  });

  it("leaves links that existed before the migration untouched (the backfill marks them handled)", async () => {
    const svc = await open();
    await upsert(svc, pr("WEB-1"));
    await upsert(svc, pr("WEB-2", { draft: true }));
    const merged = pr("WEB-3");
    await upsert(svc, merged);
    await upsert(svc, update(merged.number, { state: "merged", merged_at: fake.now.toISOString() }));
    // As GH-5 to GH-7 left them: acted_state null. Then the migration runs.
    await sql`UPDATE github_task_pull_requests SET acted_state = NULL`.execute(svc.db);
    await m0005_acted_state.up(svc.db);
    const states = await sql<{ acted_state: string }>`SELECT acted_state FROM github_task_pull_requests ORDER BY acted_state`.execute(svc.db);
    expect(states.rows.map((r) => r.acted_state)).toEqual(["draft", "merged", "ready"]);

    await set(svc, "pr_opened_moves_to_review", true);
    await set(svc, "pr_merged_moves_to_done", true);
    expect(await runPrAutomation(svc)).toMatchObject({ handled: 0, moved: [] });
    expect([await category(svc, "WEB-1"), await category(svc, "WEB-3")]).toEqual(["todo", "todo"]);
  });
});

describe("pr_opened_moves_to_review", () => {
  it("moves the task to review once, as GitHub, with a comment; the next run finds the link settled", async () => {
    const svc = await open();
    await set(svc, "pr_opened_moves_to_review", true);
    await upsert(svc, pr("WEB-1"));
    expect(await runPrAutomation(svc)).toEqual({ handled: 1, moved: [{ task: "WEB-1", to: "review" }], comments: 0, refused: [], pending: [] });
    const t = await svc.services.tasks.getTask("WEB-1");
    expect(t.status).toBe("In Review");
    expect(t.comments).toMatchObject([{ author: "github", body: "PR #1 is ready for review, so the task moves to review (process setting pr_opened_moves_to_review)." }]);
    const entries = t.recent_activity.length;

    expect(await runPrAutomation(svc)).toEqual({ handled: 0, moved: [], comments: 0, refused: [], pending: [] });
    expect((await svc.services.tasks.getTask("WEB-1")).recent_activity).toHaveLength(entries);
  });

  it("waits for a draft to become ready", async () => {
    const svc = await open();
    await set(svc, "pr_opened_moves_to_review", true);
    const draft = pr("WEB-1", { draft: true });
    await upsert(svc, draft);
    expect((await runPrAutomation(svc)).moved).toEqual([]);
    await upsert(svc, update(draft.number, { draft: false }));
    expect((await runPrAutomation(svc)).moved).toEqual([{ task: "WEB-1", to: "review" }]);
  });

  it("counts linking an already open PR by hand as an event", async () => {
    const svc = await open();
    await set(svc, "pr_opened_moves_to_review", true);
    const open_ = fake.addPullRequest("acme/web", { title: "No ref here", head_branch: "misc" });
    await upsert(svc, open_);
    expect(await runPrAutomation(svc)).toMatchObject({ handled: 0, moved: [] });
    await svc.services.pullRequests.link({ task: "WEB-2", pull_request: "1" });
    expect((await runPrAutomation(svc)).moved).toEqual([{ task: "WEB-2", to: "review" }]);
  });

  it("never moves a task backwards: not out of review, done or cancelled, and not from review to review", async () => {
    const svc = await open();
    await set(svc, "pr_opened_moves_to_review", true);
    await svc.services.taskWrites.updateTask({ task: "WEB-1", status: "done" });
    await svc.services.taskWrites.updateTask({ task: "WEB-2", status: "cancelled" });
    await svc.services.taskWrites.updateTask({ task: "WEB-3", status: "review" });
    for (const ref of ["WEB-1", "WEB-2", "WEB-3"]) await upsert(svc, pr(ref));
    expect(await runPrAutomation(svc)).toMatchObject({ handled: 3, moved: [] });
    expect([await category(svc, "WEB-1"), await category(svc, "WEB-2"), await category(svc, "WEB-3")]).toEqual(["done", "cancelled", "review"]);
  });

  it("under the evidence gate, leaves a comment instead of moving, once, and never overrides it", async () => {
    const svc = await open();
    await set(svc, "pr_opened_moves_to_review", true);
    await set(svc, "evidence_required_for_review", true);
    const update_ = vi.spyOn(svc.services.taskWrites.constructor.prototype, "updateTask");
    await upsert(svc, pr("WEB-1"));
    expect(await runPrAutomation(svc)).toEqual({ handled: 1, moved: [], comments: 1, refused: [], pending: [] });
    expect(await category(svc, "WEB-1")).toBe("todo");
    expect(await comments(svc, "WEB-1")).toEqual([
      'PR #1 is ready for review, but WEB requires evidence before review; add it with add_evidence (task: "WEB-1"), then move the task.',
    ]);
    expect(update_.mock.calls.every(([input]) => !(input as { override_evidence?: boolean }).override_evidence)).toBe(true);
    expect(await runPrAutomation(svc)).toMatchObject({ handled: 0, comments: 0 });
  });
});

describe("pr_merged_moves_to_done", () => {
  it("moves when one PR merged and the other then closed, with a comment naming the close", async () => {
    const svc = await open();
    await set(svc, "pr_merged_moves_to_done", true);
    const a = pr("WEB-1");
    const b = pr("WEB-1", { head_branch: "WEB-1-more" });
    await upsert(svc, a);
    await upsert(svc, b);
    await upsert(svc, update(a.number, { state: "merged", merged_at: fake.now.toISOString() }));
    expect((await runPrAutomation(svc)).moved).toEqual([]);
    expect(await category(svc, "WEB-1")).toBe("todo");

    await upsert(svc, update(b.number, { state: "closed", closed_at: fake.now.toISOString() }));
    expect(await runPrAutomation(svc)).toMatchObject({ moved: [{ task: "WEB-1", to: "done" }], comments: 0 });
    expect(await category(svc, "WEB-1")).toBe("done");
    expect(await comments(svc, "WEB-1")).toEqual(["PR #2 was closed without merging; every pull request linked to the task is merged or closed, so it moves to done (process setting pr_merged_moves_to_done)."]);
  });

  it("moves when one PR merged and the open one is then unlinked", async () => {
    const svc = await open();
    await set(svc, "pr_merged_moves_to_done", true);
    const a = pr("WEB-1");
    await upsert(svc, a);
    await upsert(svc, fake.addPullRequest("acme/web", { title: "Other", head_branch: "other" }));
    await svc.services.pullRequests.link({ task: "WEB-1", pull_request: "2" });
    await upsert(svc, update(a.number, { state: "merged", merged_at: fake.now.toISOString() }));
    expect((await runPrAutomation(svc)).moved).toEqual([]);

    await svc.services.pullRequests.unlink({ task: "WEB-1", pull_request: "2" });
    expect((await runPrAutomation(svc)).moved).toEqual([{ task: "WEB-1", to: "done" }]);
    expect(await comments(svc, "WEB-1")).toEqual([expect.stringMatching(/^PR #2 is no longer linked; every pull request/)]);
  });

  it("only comments on a PR closed without merging when nothing merged", async () => {
    const svc = await open();
    await set(svc, "pr_merged_moves_to_done", true);
    const a = pr("WEB-1");
    await upsert(svc, a);
    await upsert(svc, update(a.number, { state: "closed", closed_at: fake.now.toISOString() }));
    expect(await runPrAutomation(svc)).toEqual({ handled: 1, moved: [], comments: 1, refused: [], pending: [] });
    expect(await category(svc, "WEB-1")).toBe("todo");
    expect(await comments(svc, "WEB-1")).toEqual(["PR #1 was closed without merging."]);
  });

  it("doesn't move a cancelled task", async () => {
    const svc = await open();
    await set(svc, "pr_merged_moves_to_done", true);
    await svc.services.taskWrites.updateTask({ task: "WEB-1", status: "cancelled" });
    const a = pr("WEB-1");
    await upsert(svc, a);
    await upsert(svc, update(a.number, { state: "merged", merged_at: fake.now.toISOString() }));
    expect((await runPrAutomation(svc)).moved).toEqual([]);
    expect(await category(svc, "WEB-1")).toBe("cancelled");
  });
});

describe("durability", () => {
  it("picks up a merge whose run never happened (a crash after the upsert)", async () => {
    const svc = await open();
    await set(svc, "pr_merged_moves_to_done", true);
    const a = pr("WEB-1");
    await upsert(svc, a);
    await runPrAutomation(svc);
    // The merge is stored, then the process dies before the automation runs.
    await upsert(svc, update(a.number, { state: "merged", merged_at: fake.now.toISOString() }));
    expect((await runPrAutomation(svc)).moved).toEqual([{ task: "WEB-1", to: "done" }]);
  });

  it("doesn't move twice when it crashed between the move and marking the link", async () => {
    const svc = await open();
    await set(svc, "pr_opened_moves_to_review", true);
    await upsert(svc, pr("WEB-1"));
    vi.spyOn(AutomationRepository.prototype, "markHandled").mockRejectedValueOnce(new Error("crash"));
    await expect(runPrAutomation(svc)).rejects.toThrow("crash");
    expect(await category(svc, "WEB-1")).toBe("review");
    expect(await runPrAutomation(svc)).toEqual({ handled: 1, moved: [], comments: 0, refused: [], pending: [] });
    expect(await comments(svc, "WEB-1")).toHaveLength(1);
  });

  it("never moves a task in an archived space, and marks its links handled", async () => {
    const svc = await open();
    await set(svc, "pr_opened_moves_to_review", true);
    await upsert(svc, pr("WEB-1"));
    await svc.services.spaces.updateSpace({ space: "WEB", archived: true });
    expect(await runPrAutomation(svc)).toEqual({ handled: 1, moved: [], comments: 0, refused: [], pending: [] });
    await svc.services.spaces.updateSpace({ space: "WEB", archived: false });
    expect(await runPrAutomation(svc)).toMatchObject({ handled: 0, moved: [] });
    expect(await category(svc, "WEB-1")).toBe("todo");
  });
});

describe("refusals and overlapping runs", () => {
  it("reports a move Tasker refuses (no review status) and marks the link handled", async () => {
    const svc = await open();
    await svc.services.spaces.createSpace({ name: "Flow", key: "FLOW", statuses: [{ name: "Ready", category: "todo" }, { name: "Shipped", category: "done" }] });
    await svc.services.spaceRepos.set("FLOW", { repo: "acme/web" });
    await svc.services.taskWrites.createTasks({ space: "FLOW", tasks: [{ title: "x" }] });
    await svc.services.processSettings.setProcessSetting({ name: "pr_opened_moves_to_review", value: true });
    await upsert(svc, pr("FLOW-1"));
    const res = await runPrAutomation(svc);
    expect(res).toMatchObject({ handled: 1, moved: [], pending: [], refused: [{ task: "FLOW-1", reason: expect.stringContaining('Unknown status "review"') }] });
    expect(await runPrAutomation(svc)).toMatchObject({ handled: 0, refused: [] });
  });

  it("still posts the closed-unmerged comment when the move in the same run is refused", async () => {
    const svc = await open();
    await svc.services.spaces.createSpace({ name: "Flow", key: "FLOW", statuses: [{ name: "Ready", category: "todo" }, { name: "Shipped", category: "done" }] });
    await svc.services.spaceRepos.set("FLOW", { repo: "acme/web" });
    await svc.services.taskWrites.createTasks({ space: "FLOW", tasks: [{ title: "x" }] });
    await svc.services.processSettings.setProcessSetting({ name: "pr_opened_moves_to_review", value: true });
    await svc.services.processSettings.setProcessSetting({ name: "pr_merged_moves_to_done", value: true });
    const closing = pr("FLOW-1");
    await upsert(svc, closing);
    await runPrAutomation(svc);
    await upsert(svc, pr("FLOW-1", { head_branch: "FLOW-1-again" }));
    await upsert(svc, update(closing.number, { state: "closed", closed_at: fake.now.toISOString() }));
    const res = await runPrAutomation(svc);
    expect(res).toMatchObject({ handled: 2, comments: 1, refused: [{ task: "FLOW-1" }] });
    expect(await comments(svc, "FLOW-1")).toEqual(["PR #1 was closed without merging."]);
  });

  it("leaves a task pending when its space's settings can't be read", async () => {
    const svc = await open();
    await upsert(svc, pr("WEB-1"));
    const read = vi.spyOn(svc.services.processSettings.constructor.prototype, "getProcessSettings").mockRejectedValueOnce(new Error("db gone"));
    expect(await runPrAutomation(svc)).toMatchObject({ handled: 0, pending: [{ task: "WEB-1", reason: "db gone" }] });
    read.mockRestore();
    expect(await runPrAutomation(svc)).toMatchObject({ handled: 1, pending: [] });
  });

  it("two first runs at once both act as github: the second registration finds the first's", async () => {
    const svc = await open();
    await set(svc, "pr_opened_moves_to_review", true);
    await upsert(svc, pr("WEB-1"));
    const results = await Promise.all([runPrAutomation(svc), runPrAutomation(svc)]);
    expect(results.flatMap((r) => r.moved)).toEqual([{ task: "WEB-1", to: "review" }]);
    expect(await comments(svc, "WEB-1")).toHaveLength(1);
    expect(results.reduce((n, r) => n + r.handled, 0)).toBeLessThanOrEqual(1);
  });

  it("two runs at once post a closed-unmerged comment once", async () => {
    const svc = await open();
    await set(svc, "pr_merged_moves_to_done", true);
    const a = pr("WEB-1");
    await upsert(svc, a);
    await runPrAutomation(svc);
    await upsert(svc, update(a.number, { state: "closed", closed_at: fake.now.toISOString() }));
    const results = await Promise.all([runPrAutomation(svc), runPrAutomation(svc)]);
    expect(results.reduce((n, r) => n + r.comments, 0)).toBe(1);
    expect(await comments(svc, "WEB-1")).toEqual(["PR #1 was closed without merging."]);
  });

  it("puts the link back when posting its comment fails, so the next run posts it", async () => {
    const svc = await open();
    await set(svc, "pr_merged_moves_to_done", true);
    const a = pr("WEB-1");
    await upsert(svc, a);
    await runPrAutomation(svc);
    await upsert(svc, update(a.number, { state: "closed", closed_at: fake.now.toISOString() }));
    vi.spyOn(svc.services.comments.constructor.prototype, "addComment").mockRejectedValueOnce(new Error("db gone"));
    expect(await runPrAutomation(svc)).toMatchObject({ handled: 0, comments: 0, pending: [{ task: "WEB-1", reason: "db gone" }] });
    expect(await runPrAutomation(svc)).toMatchObject({ handled: 1, comments: 1, pending: [] });
    expect(await comments(svc, "WEB-1")).toEqual(["PR #1 was closed without merging."]);
  });

  it("doesn't let a late mark from an older read put a link back to pending", async () => {
    const svc = await open();
    const a = pr("WEB-1");
    await upsert(svc, a);
    const rows = new AutomationRepository();
    const [stale] = await rows.pending(svc.db);
    await runPrAutomation(svc);
    await upsert(svc, update(a.number, { state: "merged", merged_at: fake.now.toISOString() }));
    await runPrAutomation(svc);
    expect(await rows.markHandled(svc.db, stale!)).toBe(false);
    expect(await rows.pending(svc.db)).toEqual([]);
  });
});

describe("runPrAutomation", () => {
  const moveEntry = async (svc: Svc) => (await svc.services.tasks.getTask("WEB-1")).recent_activity.find((e) => e.action === "status_changed");

  it("acts as the shared github persona, via the server's actor on the base handle", async () => {
    const svc = await open();
    await set(svc, "pr_opened_moves_to_review", true);
    await upsert(svc, pr("WEB-1"));
    await runPrAutomation(svc);
    expect(await moveEntry(svc)).toMatchObject({ actor: "github", via: "server" });
    expect((await svc.services.actors.listActors()).find((a) => a.id === "github")).toMatchObject({ kind: "agent", display_name: "GitHub", owner: null });
  });

  it("records the caller as via, for a member's handle too", async () => {
    const svc = await open();
    await set(svc, "pr_opened_moves_to_review", true);
    const { token } = await svc.services.tokens.createToken({ actor: "bob", kind: "human", role: "member" });
    const bob = (await svc.authenticate(token))!;
    await upsert(svc, pr("WEB-1"));
    await runPrAutomation(bob);
    expect(await moveEntry(svc)).toMatchObject({ actor: "github", via: "bob" });
  });
});
