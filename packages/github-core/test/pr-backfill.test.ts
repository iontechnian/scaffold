// GH-9 (docs/suite/github.md §7 and §9): `scaffold github backfill [SPACE]` links the PRs older
// tasks recorded in metadata.pr, as manual links that start handled (acted_state at the PR's current
// automation state), so the status automation never acts on them. Idempotent.
import { randomBytes } from "node:crypto";
import { Scaffold, withNeeds } from "@scaffold/platform-core";
import { TaskerSubjectActivity, taskerModule } from "@scaffold/tasker-core";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createGitHubModule, GITHUB_PROCESS_SETTINGS, metadataPullRequests, PullRequestDetail, runPrAutomation } from "../src/index.js";
import { FakeGitHub } from "./fake-github.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const TOKEN = "github_pat_11AAAAAAA0secretvalue9fQ2";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  while (cleanups.length) await cleanups.pop()!();
});

let fake: FakeGitHub;
beforeEach(() => {
  fake = new FakeGitHub();
  fake.validTokens = new Set([TOKEN]);
  vi.stubEnv("SCAFFOLD_SECRET_KEY", randomBytes(32).toString("base64"));
});

/** WEB has acme/web, OPS acme/ops, DOCS no repo. Tasks are created by the caller. */
async function open() {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const modules = [
    withNeeds(taskerModule, { detailEnrichers: [new PullRequestDetail()], processSettings: GITHUB_PROCESS_SETTINGS }),
    withNeeds(createGitHubModule({ api: fake.factory }), { subjectActivity: new TaskerSubjectActivity() }),
  ] as const;
  const svc = await Scaffold.open({ modules, databaseUrl: db.url, actor: { id: "admin", kind: "human", display_name: "Admin" } });
  cleanups.push(() => svc.close());
  const s = svc.services;
  await s.spaces.createSpace({ name: "Website", key: "WEB" });
  await s.spaces.createSpace({ name: "Operations", key: "OPS" });
  await s.spaces.createSpace({ name: "Documentation", key: "DOCS" });
  await s.githubConnection.connect({ token: TOKEN });
  fake.addRepo("acme/web");
  fake.addRepo("acme/ops");
  fake.addRepo("acme/other");
  await s.spaceRepos.set("WEB", { repo: "acme/web" });
  await s.spaceRepos.set("OPS", { repo: "acme/ops" });
  return svc;
}

type Svc = Awaited<ReturnType<typeof open>>;
const tasks = (svc: Svc, space: string, ...metadata: (Record<string, unknown> | undefined)[]) =>
  svc.services.taskWrites.createTasks({ space, tasks: metadata.map((m, i) => ({ title: `Task ${i + 1}`, ...(m ? { metadata: m } : {}) })) });
const backfill = (svc: Svc, space?: string) => svc.services.prBackfill.run(svc.services, { space });
const links = async (svc: Svc) =>
  (
    await sql<{ task_id: string; number: number; source: string; removed: string | null; acted_state: string | null }>`
      SELECT l.task_id, p.number, l.source, l.removed, l.acted_state FROM github_task_pull_requests l
      JOIN github_pull_requests p ON p.id = l.pull_request_id ORDER BY p.number, l.task_id`.execute(svc.db)
  ).rows;

describe("metadataPullRequests", () => {
  it("parses github.com PR URLs, one or a list, and marks anything else", () => {
    expect(metadataPullRequests({ pr: "https://github.com/acme/web/pull/7" })).toEqual([{ value: "https://github.com/acme/web/pull/7", owner: "acme", name: "web", number: 7 }]);
    expect(metadataPullRequests({ pr: [" https://github.com/Acme/Web/pull/8/files ", "#9", 10] })).toEqual([
      { value: "https://github.com/Acme/Web/pull/8/files", owner: "Acme", name: "Web", number: 8 },
      { value: "#9", owner: null },
      { value: "10", owner: null },
    ]);
    expect(metadataPullRequests({ pr: "https://github.com/acme/web/issues/3" })).toEqual([{ value: "https://github.com/acme/web/issues/3", owner: null }]);
    expect(metadataPullRequests({ branch: "x" })).toEqual([]);
    expect(metadataPullRequests({ pr: null })).toEqual([]);
    expect(metadataPullRequests(null)).toEqual([]);
  });
});

describe("the backfill", () => {
  it("links metadata.pr URLs of the space's repo as manual links, skipping other repos and non-URLs", async () => {
    const svc = await open();
    const open1 = fake.addPullRequest("acme/web", { title: "Login" });
    const merged = fake.addPullRequest("acme/web", { title: "Signup", state: "merged", merged_at: fake.now.toISOString(), closed_at: fake.now.toISOString() });
    const draft = fake.addPullRequest("acme/web", { title: "Logout", draft: true });
    const ops = fake.addPullRequest("acme/ops", { title: "Deploy" });
    await tasks(
      svc,
      "WEB",
      { pr: open1.url, branch: "WEB-1-login" },
      { pr: [`https://github.com/ACME/web/pull/${merged.number}/files`, `https://github.com/acme/other/pull/1`, merged.url] },
      { pr: "see the PR" },
      undefined,
      { pr: `https://github.com/acme/web/pull/${draft.number}` },
    );
    await tasks(svc, "OPS", { pr: ops.url });
    await tasks(svc, "DOCS", { pr: open1.url });

    const report = await backfill(svc);
    expect(report.spaces).toEqual([
      { space: "OPS", repo: "acme/ops", tasks_with_pr: 1, complete: true },
      { space: "WEB", repo: "acme/web", tasks_with_pr: 4, complete: true },
    ]);
    expect(report.linked).toEqual([
      { task: "OPS-1", pull_request: "acme/ops#1", state: "ready" },
      { task: "WEB-1", pull_request: "acme/web#1", state: "ready" },
      { task: "WEB-2", pull_request: "acme/web#2", state: "merged" },
      { task: "WEB-5", pull_request: "acme/web#3", state: "draft" },
    ]);
    expect(report.skipped).toEqual([
      { task: "WEB-2", value: "https://github.com/acme/other/pull/1", reason: "other_repo", detail: "acme/other#1 isn't in WEB's repo acme/web" },
      { task: "WEB-2", value: merged.url, reason: "already_linked", detail: "acme/web#2 is listed twice in WEB-2's metadata.pr" },
      { task: "WEB-3", value: "see the PR", reason: "not_a_pull_request", detail: "not a github.com pull request URL" },
    ]);

    const t = await svc.services.tasks.getTask("WEB-2");
    expect(t.pull_requests).toMatchObject([{ number: merged.number, state: "merged", linked: "manual" }]);
    expect(t.recent_activity.map((a) => a.summary)).toContain(`Admin linked PR #${merged.number} to WEB-2 from its metadata.pr`);
    // Each link starts handled, at its PR's automation state.
    expect((await links(svc)).map((l) => [l.number, l.source, l.removed, l.acted_state])).toEqual([
      [1, "manual", null, "ready"],
      [1, "manual", null, "ready"],
      [2, "manual", null, "merged"],
      [3, "manual", null, "draft"],
    ]);
  });

  it("changes nothing when run again: no GitHub calls, no links, no activity", async () => {
    const svc = await open();
    const pr = fake.addPullRequest("acme/web", { title: "Login" });
    await tasks(svc, "WEB", { pr: pr.url });
    expect((await backfill(svc)).linked).toHaveLength(1);
    const before = await links(svc);
    const entries = (await svc.services.activity.getActivity({ limit: 500 })).entries.length;
    const calls = fake.calls.length;

    const again = await backfill(svc);
    expect(again.linked).toEqual([]);
    expect(again.skipped).toEqual([{ task: "WEB-1", value: pr.url, reason: "already_linked", detail: "acme/web#1 is already linked to WEB-1" }]);
    expect(await links(svc)).toEqual(before);
    expect((await svc.services.activity.getActivity({ limit: 500 })).entries).toHaveLength(entries);
    expect(fake.calls.length).toBe(calls);
  });

  it("leaves a PR alone that is already linked automatically, or was unlinked by hand", async () => {
    const svc = await open();
    const auto = fake.addPullRequest("acme/web", { title: "WEB-1: Login" });
    const unlinked = fake.addPullRequest("acme/web", { title: "Signup" });
    await tasks(svc, "WEB", { pr: auto.url }, { pr: unlinked.url });
    await svc.services.pullRequests.upsertFromGitHub(auto);
    await svc.services.pullRequests.link({ task: "WEB-2", pull_request: String(unlinked.number) });
    await svc.services.pullRequests.unlink({ task: "WEB-2", pull_request: String(unlinked.number) });

    const report = await backfill(svc);
    expect(report.linked).toEqual([]);
    expect(report.skipped.map((s) => [s.task, s.reason])).toEqual([
      ["WEB-1", "already_linked"],
      ["WEB-2", "unlinked"],
    ]);
    expect((await links(svc)).map((l) => [l.number, l.source, l.removed])).toEqual([
      [1, "auto", null],
      [2, "manual", "unlinked"],
    ]);
    // A link that went live, or was unlinked by hand, after the backfill looked is left as it is too,
    // and the answer says so, so the report doesn't count it as linked.
    expect(await svc.services.pullRequests.link({ task: "WEB-1", pull_request: String(auto.number) }, { backfill: true })).toMatchObject({ left: "already_linked" });
    expect(await svc.services.pullRequests.link({ task: "WEB-2", pull_request: String(unlinked.number) }, { backfill: true })).toMatchObject({ left: "unlinked" });
    expect((await links(svc)).map((l) => [l.number, l.source, l.removed])).toEqual([
      [1, "auto", null],
      [2, "manual", "unlinked"],
    ]);
  });

  it("doesn't move tasks with the automation settings on, including tasks a fetched merged PR names", async () => {
    const svc = await open();
    for (const name of ["pr_opened_moves_to_review", "pr_merged_moves_to_done"] as const) {
      await svc.services.processSettings.setProcessSetting({ space: "WEB", name, value: true });
    }
    // Its body names WEB-4, an open PR: that auto link is acted on as a sync would act on it.
    const ready = fake.addPullRequest("acme/web", { title: "Login", body: "Tasks: WEB-4" });
    // Its body names WEB-3 too, so its fetch auto-links WEB-3: that link is an old PR as well.
    const merged = fake.addPullRequest("acme/web", { title: "Signup", body: "Tasks: WEB-3", state: "merged", merged_at: fake.now.toISOString(), closed_at: fake.now.toISOString() });
    await tasks(svc, "WEB", { pr: ready.url }, { pr: merged.url }, undefined, undefined);

    expect((await backfill(svc)).linked).toHaveLength(2);
    expect((await links(svc)).map((l) => [l.number, l.source, l.acted_state])).toEqual([
      [1, "manual", "ready"],
      [1, "auto", null],
      [2, "manual", "merged"],
      [2, "auto", "merged"],
    ]);
    expect((await runPrAutomation(svc)).moved).toEqual([{ task: "WEB-4", to: "review" }]);
    for (const ref of ["WEB-1", "WEB-2", "WEB-3"]) expect((await svc.services.tasks.getTask(ref)).status_category).toBe("todo");

    // What happens afterwards is acted on as usual: the ready PR merges.
    fake.advance(1000);
    await svc.services.pullRequests.upsertFromGitHub(fake.updatePullRequest("acme/web", ready.number, { state: "merged" }));
    expect((await runPrAutomation(svc)).moved).toEqual([
      { task: "WEB-1", to: "done" },
      { task: "WEB-4", to: "done" },
    ]);
  });

  it("links a URL with the repo's old name after a rename, and looks each other name up once", async () => {
    const svc = await open();
    const pr = fake.addPullRequest("acme/web", { title: "Login" });
    const oldUrl = pr.url;
    fake.renameRepo("acme/web", "acme/site");
    await svc.services.spaceRepos.set("WEB", { repo: "acme/site" });
    await tasks(svc, "WEB", { pr: oldUrl }, { pr: "https://github.com/acme/other/pull/1" }, { pr: "https://github.com/acme/other/pull/2" }, { pr: "https://github.com/acme/gone/pull/3" });
    const calls = fake.calls.length;

    const report = await backfill(svc, "WEB");
    expect(report.linked).toEqual([{ task: "WEB-1", pull_request: "acme/site#1", state: "ready" }]);
    expect(report.skipped.map((s) => [s.task, s.reason, s.detail])).toEqual([
      ["WEB-2", "other_repo", "acme/other#1 isn't in WEB's repo acme/site"],
      ["WEB-3", "other_repo", "acme/other#2 isn't in WEB's repo acme/site"],
      ["WEB-4", "other_repo", "acme/gone#3 isn't in WEB's repo acme/site: GitHub has no repo acme/gone the token can read"],
    ]);
    // acme/web and acme/other looked up once each, acme/gone once; one PR fetched.
    expect(fake.calls.slice(calls).map((c) => c.method).sort()).toEqual(["pullRequest", "repo", "repo", "repo"]);
  });

  it("reports a PR GitHub doesn't have and goes on; stops when GitHub is unreachable", async () => {
    const svc = await open();
    const pr = fake.addPullRequest("acme/web", { title: "Login" });
    await tasks(svc, "WEB", { pr: "https://github.com/acme/web/pull/99" }, { pr: pr.url });

    const report = await backfill(svc);
    expect(report.skipped).toMatchObject([{ task: "WEB-1", reason: "failed", detail: expect.stringContaining("acme/web#99") }]);
    expect(report.linked.map((l) => l.task)).toEqual(["WEB-2"]);

    // Refused access to the repo: its other PRs aren't tried.
    await tasks(svc, "WEB", { pr: "https://github.com/acme/web/pull/97" }, { pr: "https://github.com/acme/web/pull/96" });
    fake.failNext("pullRequest", "forbidden");
    const calls = fake.calls.length;
    const refused = await backfill(svc);
    expect(refused.skipped.map((s) => [s.task, s.reason, s.detail.slice(0, 17)])).toEqual([
      ["WEB-1", "failed", "scripted forbidde"],
      ["WEB-2", "already_linked", "acme/web#1 is alr"],
      ["WEB-3", "failed", "not tried: GitHub"],
      ["WEB-4", "failed", "not tried: GitHub"],
    ]);
    expect(fake.calls.length - calls).toBe(1);

    await tasks(svc, "WEB", { pr: "https://github.com/acme/web/pull/98" });
    fake.failNext("pullRequest", "unavailable");
    await expect(backfill(svc)).rejects.toMatchObject({ reason: "unavailable" });
  });

  it("stops before its next task once the stop signal fires, and a run after it carries on", async () => {
    const svc = await open();
    const a = fake.addPullRequest("acme/web", { title: "Login" });
    await tasks(svc, "WEB", { pr: a.url });
    const calls = fake.calls.length;
    // The server is shutting down: no task is tried, and GitHub isn't called.
    const stopped = await svc.services.prBackfill.run(svc.services, {}, { signal: AbortSignal.abort() });
    expect(stopped).toMatchObject({ stopped: true, spaces: [{ space: "OPS" }, { space: "WEB" }], linked: [], skipped: [] });
    expect(fake.calls.length).toBe(calls);
    expect(await backfill(svc)).toMatchObject({ stopped: false, linked: [{ task: "WEB-1" }] });
  });

  it("backfills one space when asked, refusing one without a repo, and is admin-only", async () => {
    const svc = await open();
    const web = fake.addPullRequest("acme/web", { title: "Login" });
    const ops = fake.addPullRequest("acme/ops", { title: "Deploy" });
    await tasks(svc, "WEB", { pr: web.url });
    await tasks(svc, "OPS", { pr: ops.url });

    expect((await backfill(svc, "ops")).linked.map((l) => l.task)).toEqual(["OPS-1"]);
    await expect(backfill(svc, "DOCS")).rejects.toMatchObject({ code: "VALIDATION", hint: expect.stringContaining("github repo set DOCS") });
    await expect(backfill(svc, "NOPE")).rejects.toMatchObject({ code: "NOT_FOUND" });

    const { token } = await svc.services.tokens.createToken({ actor: "bob", kind: "human", role: "member" });
    const bob = (await svc.authenticate(token))!;
    await expect(bob.services.prBackfill.run(bob.services)).rejects.toMatchObject({ code: "FORBIDDEN", hint: expect.stringContaining("scaffold github backfill") });
    expect((await links(svc)).map((l) => l.number)).toEqual([1]);
  });

  it("skips archived spaces and says so when GitHub isn't connected", async () => {
    const svc = await open();
    const web = fake.addPullRequest("acme/web", { title: "Login" });
    await tasks(svc, "WEB", { pr: web.url });
    await svc.services.spaces.updateSpace({ space: "WEB", archived: true });
    expect((await backfill(svc)).spaces.map((s) => s.space)).toEqual(["OPS"]);
    await expect(backfill(svc, "WEB")).rejects.toMatchObject({ code: "VALIDATION", message: expect.stringContaining("archived") });

    await svc.services.githubConnection.disconnect();
    await expect(backfill(svc)).rejects.toMatchObject({ code: "VALIDATION", message: "GitHub isn't connected." });
  });
});
