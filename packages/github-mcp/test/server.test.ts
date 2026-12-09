// GH-6 (docs/suite/github.md §9): GitHub's MCP module composed after Tasker's, as the server composes
// it: link_pull_request and unlink_pull_request, and GitHub's section of the instructions.
import { randomBytes } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createGitHubModule, GITHUB_PROCESS_SETTINGS, githubModule, PullRequestDetail, PullRequestSummary, SpaceRepoPart } from "@scaffold/github-core";
import { Scaffold, withNeeds } from "@scaffold/platform-core";
import { createMcpServer } from "@scaffold/platform-mcp";
import { TaskerSubjectActivity, taskerModule } from "@scaffold/tasker-core";
import { taskerMcp } from "@scaffold/tasker-mcp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GITHUB_INSTRUCTIONS, githubMcp } from "../src/index.js";
import { FakeGitHub } from "../../github-core/test/fake-github.js";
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

async function client(svc: Parameters<typeof createMcpServer>[0], modules: Parameters<typeof createMcpServer>[1]) {
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  await (await createMcpServer(svc, modules)).connect(serverSide);
  const c = new Client({ name: "test", version: "0.0.0" });
  await c.connect(clientSide);
  cleanups.push(() => c.close());
  return c;
}

/**
 * Opened as the server composes it, the human admin `alice` setting up and the agent `dev` calling the
 * tools. WEB has acme/web, OPS has none; WEB-1, WEB-2 and OPS-1 exist.
 */
async function connect() {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const modules = [
    withNeeds(taskerModule, { spaceParts: [new SpaceRepoPart()], detailEnrichers: [new PullRequestDetail()], summaryEnrichers: [new PullRequestSummary()], processSettings: GITHUB_PROCESS_SETTINGS }),
    withNeeds(createGitHubModule({ api: fake.factory }), { subjectActivity: new TaskerSubjectActivity() }),
  ] as const;
  const svc = await Scaffold.open({ modules, databaseUrl: db.url, actor: { id: "alice", kind: "human", display_name: "Alice" } });
  cleanups.push(() => svc.close());
  const s = svc.services;
  await s.spaces.createSpace({ name: "Website", key: "WEB" });
  await s.spaces.createSpace({ name: "Operations", key: "OPS" });
  await s.githubConnection.connect({ token: TOKEN });
  fake.addRepo("acme/web");
  fake.addRepo("acme/other");
  await s.spaceRepos.set("WEB", { repo: "acme/web" });
  await s.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Login" }, { title: "Signup" }] });
  await s.taskWrites.createTasks({ space: "OPS", tasks: [{ title: "Deploy" }] });
  const c = await client(await svc.as({ id: "dev", kind: "agent" }), [taskerMcp, githubMcp]);
  const call = async (name: string, args: Record<string, unknown>) => {
    const res = await c.callTool({ name, arguments: args });
    return { isError: !!res.isError, data: JSON.parse((res.content as { text: string }[])[0]!.text) };
  };
  const prsOf = async (ref: string) => (await call("get_task", { task: ref })).data.pull_requests as { number: number; linked: string }[] | undefined;
  return { svc, c, call, prsOf };
}

describe("githubMcp", () => {
  it("lists the two tools after Tasker's, with GitHub's section of the instructions", async () => {
    expect(githubMcp.name).toBe(githubModule.name);
    const db = await freshDatabase();
    cleanups.push(db.drop);
    const svc = await Scaffold.open({ modules: [taskerModule, githubModule] as const, databaseUrl: db.url, actor: { id: "tester", kind: "agent" } });
    cleanups.push(() => svc.close());
    const c = await client(svc, [taskerMcp, githubMcp]);
    const tools = (await c.listTools()).tools;
    expect(tools.slice(-2).map((t) => t.name)).toEqual(["link_pull_request", "unlink_pull_request"]);
    for (const t of tools.slice(-2)) {
      expect(Object.keys(t.inputSchema.properties ?? {})).toEqual(["task", "pull_request", "actor"]);
      for (const p of Object.values(t.inputSchema.properties ?? {})) expect((p as { description?: string }).description).toBeTruthy();
    }
    // No tool reads or sets the token, a space's repo or the process settings.
    expect(tools.map((t) => t.name).filter((n) => /github|repo|token|connect|process/.test(n))).toEqual([]);
    expect(c.getInstructions()).toContain(GITHUB_INSTRUCTIONS);
    expect(GITHUB_INSTRUCTIONS).toMatch(/<REF>-<slug>/);
    expect(GITHUB_INSTRUCTIONS).toMatch(/Task:/);
    expect(GITHUB_INSTRUCTIONS).toMatch(/pull_requests/);
    expect(GITHUB_INSTRUCTIONS).toMatch(/metadata\.pr/);
  });
});

describe("link_pull_request", () => {
  it("links by URL, by owner/repo#N and by number, as a manual link, fetching the PR", async () => {
    const { call, prsOf } = await connect();
    fake.addPullRequest("acme/web", { title: "Refactor" });
    fake.addPullRequest("acme/web", { title: "Cleanup" });
    fake.addPullRequest("acme/web", { title: "Tests" });

    const byUrl = await call("link_pull_request", { task: "WEB-1", pull_request: "https://github.com/acme/web/pull/1" });
    expect(byUrl).toMatchObject({ isError: false, data: { task: "WEB-1", pull_request: { uri: "github-pr://acme/web/1", title: "Refactor", linked: "manual" } } });
    const byFull = await call("link_pull_request", { task: "WEB-1", pull_request: "acme/web#2" });
    expect(byFull).toMatchObject({ isError: false, data: { pull_request: { number: 2, linked: "manual" } } });
    const byNumber = await call("link_pull_request", { task: "WEB-2", pull_request: "3" });
    expect(byNumber).toMatchObject({ isError: false, data: { task: "WEB-2", pull_request: { number: 3, title: "Tests" } } });

    expect((await prsOf("WEB-1"))!.map((p) => [p.number, p.linked]).sort()).toEqual([[1, "manual"], [2, "manual"]]);
    expect(fake.calls.filter((x) => x.method === "pullRequest")).toHaveLength(3);
    // Attributed to the agent that called the tool.
    const entry = (await call("get_task", { task: "WEB-2" })).data.recent_activity.find((e: { action: string }) => e.action === "github_pr_linked");
    expect(entry.actor).toBe("dev");
  });

  it("refuses a PR of another repo, naming the space's repo", async () => {
    const { call, prsOf } = await connect();
    fake.addPullRequest("acme/other", { title: "Elsewhere" });
    const res = await call("link_pull_request", { task: "WEB-1", pull_request: "acme/other#1" });
    expect(res.isError).toBe(true);
    expect(res.data.error).toBe("VALIDATION");
    expect(`${res.data.message} ${res.data.hint}`).toContain("acme/web");
    expect(await prsOf("WEB-1")).toBeUndefined();
  });

  it("refuses a task whose space has no repo, with how to set one", async () => {
    const { call } = await connect();
    fake.addPullRequest("acme/web", { title: "Deploy" });
    const res = await call("link_pull_request", { task: "OPS-1", pull_request: "acme/web#1" });
    expect(res).toMatchObject({ isError: true, data: { error: "VALIDATION" } });
    expect(res.data.message).toContain("no GitHub repository");
    expect(res.data.hint).toContain("scaffold-admin github repo set OPS");
  });

  it("validates the arguments", async () => {
    const { call } = await connect();
    expect((await call("link_pull_request", { task: "WEB-1", pull_request: "not a pr" })).isError).toBe(true);
  });
});

describe("unlink_pull_request", () => {
  it("takes an auto link off, and sync doesn't link it again", async () => {
    const { svc, call, prsOf } = await connect();
    await svc.services.pullRequests.upsertFromGitHub(fake.addPullRequest("acme/web", { title: "WEB-1: Login" }));
    expect((await prsOf("WEB-1"))!.map((p) => p.linked)).toEqual(["auto"]);

    const res = await call("unlink_pull_request", { task: "WEB-1", pull_request: "#1" });
    expect(res).toMatchObject({ isError: false, data: { task: "WEB-1", unlinked: { uri: "github-pr://acme/web/1", linked: "auto" } } });
    expect(await prsOf("WEB-1")).toBeUndefined();

    // The next sync still names WEB-1 in the title: the tombstone holds.
    fake.advance(60_000);
    await svc.services.pullRequests.upsertFromGitHub(fake.updatePullRequest("acme/web", 1, { title: "WEB-1: Login, reworked" }));
    expect(await prsOf("WEB-1")).toBeUndefined();

    // Linking by hand brings it back, as a manual link.
    await call("link_pull_request", { task: "WEB-1", pull_request: "1" });
    expect((await prsOf("WEB-1"))!.map((p) => p.linked)).toEqual(["manual"]);
  });

  it("answers NOT_FOUND for a PR the task doesn't list", async () => {
    const { call } = await connect();
    const res = await call("unlink_pull_request", { task: "WEB-1", pull_request: "acme/web#9" });
    expect(res).toMatchObject({ isError: true, data: { error: "NOT_FOUND" } });
    expect(res.data.hint).toBeTruthy();
  });
});

describe("the PR automation after link_pull_request and unlink_pull_request (GH-8)", () => {
  const moves = async (svc: Awaited<ReturnType<typeof connect>>["svc"], ref: string) =>
    (await svc.services.tasks.getTask(ref)).recent_activity.filter((e) => e.action === "status_changed").map((e) => ({ actor: e.actor, via: e.via, status: e.changes?.status?.[1] }));

  it("runs with the call's handle: a persona's link and unlink move the task as github, via the real connection", async () => {
    const { svc, call } = await connect();
    await svc.services.processSettings.setProcessSetting({ space: "WEB", name: "pr_opened_moves_to_review", value: true });
    await svc.services.processSettings.setProcessSetting({ space: "WEB", name: "pr_merged_moves_to_done", value: true });
    expect((await call("register_agent", { id: "helper", display_name: "Helper" })).isError).toBe(false);
    fake.addPullRequest("acme/web", { title: "Login form", head_branch: "misc" });
    expect((await call("link_pull_request", { task: "WEB-1", pull_request: "1", actor: "helper" })).isError).toBe(false);
    expect(await moves(svc, "WEB-1")).toEqual([{ actor: "github", via: "dev", status: "In Review" }]);

    // A merged PR beside the open one: unlinking the open one leaves only finished PRs.
    fake.addPullRequest("acme/web", { title: "WEB-1 follow-up", head_branch: "WEB-1-more", state: "merged", merged_at: fake.now.toISOString(), closed_at: fake.now.toISOString() });
    expect((await call("link_pull_request", { task: "WEB-1", pull_request: "2" })).isError).toBe(false);
    expect((await call("unlink_pull_request", { task: "WEB-1", pull_request: "1" })).isError).toBe(false);
    expect(await moves(svc, "WEB-1")).toEqual(expect.arrayContaining([{ actor: "github", via: "dev", status: "Done" }]));
    expect(await moves(svc, "WEB-1")).toHaveLength(2);
  });
});
