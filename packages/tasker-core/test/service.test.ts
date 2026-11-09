import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TaskerError, TaskerService } from "../src/index.js";
import { freshDatabase } from "./db.js";

let human: TaskerService;
let agentA: TaskerService;
let agentB: TaskerService;
let dropDb: () => Promise<void>;

beforeEach(async () => {
  const fresh = await freshDatabase();
  dropDb = fresh.drop;
  human = await TaskerService.open({ databaseUrl: fresh.url, actor: { id: "elly", kind: "human" } });
  agentA = await human.as({ id: "claude-a", kind: "agent" });
  agentB = await human.as({ id: "claude-b", kind: "agent" });
  await human.createSpace({ name: "Website", key: "WEB" });
});

afterEach(async () => {
  // Drop the schema even if beforeEach failed part-way, so failed runs leave nothing behind.
  try {
    await human?.close();
  } finally {
    await dropDb?.();
    human = undefined!;
    dropDb = undefined!;
  }
});

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return (e as TaskerError).code;
  }
  return "OK";
};

describe("spaces", () => {
  it("creates default statuses and a General list", async () => {
    const s = await human.getSpace("web");
    expect(s.statuses.map((x) => x.category)).toEqual(["backlog", "todo", "in_progress", "review", "done", "cancelled"]);
    expect(s.lists.map((l) => l.name)).toEqual(["General"]);
  });

  it("derives a unique key from the name", async () => {
    const s = await human.createSpace({ name: "Web Infra" });
    expect(s.key).toBe("WI");
    const t = await human.createSpace({ name: "Website 2", key: "web2" });
    expect(t.key).toBe("WEB2");
  });
});

describe("tasks", () => {
  it("creates nested tasks with sequential refs and defaults to the todo status", async () => {
    const { created } = await human.createTasks({
      tasks: [{ title: "Launch", subtasks: [{ title: "Design" }, { title: "Build", priority: "high" }] }],
    });
    expect(created.map((t) => t.ref)).toEqual(["WEB-1", "WEB-2", "WEB-3"]);
    expect(created[0]!.status).toBe("To Do");
    expect(created[0]!.subtasks_total).toBe(2);
    expect(created[2]!.parent_ref).toBe("WEB-1");
  });

  it("accepts a status category in place of a name and gives helpful errors", async () => {
    await human.createTasks({ tasks: [{ title: "A" }] });
    const t = await human.updateTask({ task: "web-1", status: "in_progress" });
    expect(t.status).toBe("In Progress");
    try {
      await human.updateTask({ task: "WEB-1", status: "shipped" });
      expect.unreachable();
    } catch (e) {
      expect((e as TaskerError).code).toBe("VALIDATION");
      expect((e as TaskerError).hint).toContain('"Done" (done)');
    }
  });

  it("records completion, activity and versioning", async () => {
    await human.createTasks({ tasks: [{ title: "A" }] });
    const done = await agentA.updateTask({ task: "WEB-1", status: "done", comment: "Shipped it", comment_kind: "result" });
    expect(done.completed_at).not.toBeNull();
    expect(done.version).toBe(2);
    expect(done.comments[0]).toMatchObject({ author: "claude-a", kind: "result" });
    expect(done.recent_activity.some((a) => a.action === "status_changed" && a.actor === "claude-a")).toBe(true);
    expect(await codeOf(human.updateTask({ task: "WEB-1", title: "x", expected_version: 1 }))).toBe("CONFLICT");
  });

  it("merges metadata and manages tags/assignees", async () => {
    await human.createTasks({ tasks: [{ title: "A", tags: ["Front End"], metadata: { a: 1 } }] });
    const t = await human.updateTask({ task: "WEB-1", add_tags: ["api"], add_assignees: ["me", "claude-a"], metadata: { b: 2, a: null } });
    expect(t.tags).toEqual(["api", "front-end"]);
    expect(t.assignees.sort()).toEqual(["claude-a", "elly"]);
    expect(t.metadata).toEqual({ b: 2 });
  });

  it("filters queries by text, tag, assignee and closed state", async () => {
    await human.createTasks({
      tasks: [
        { title: "Fix login bug", tags: ["bug"] },
        { title: "Write docs", assignees: ["claude-a"] },
        { title: "Old thing", status: "done" },
      ],
    });
    expect((await human.queryTasks({ text: "LOGIN" })).tasks.map((t) => t.ref)).toEqual(["WEB-1"]);
    expect((await human.queryTasks({ tags: ["bug"] })).total).toBe(1);
    expect((await agentA.queryTasks({ assignee: "me" })).tasks[0]!.ref).toBe("WEB-2");
    expect((await human.queryTasks({ assignee: "none" })).total).toBe(1);
    expect((await human.queryTasks({})).total).toBe(2);
    expect((await human.queryTasks({ include_closed: true })).total).toBe(3);
    expect((await human.queryTasks({ status: ["done"] })).total).toBe(1);
  });
});

describe("dependencies and readiness", () => {
  it("blocks dependents until the dependency is closed and rejects cycles", async () => {
    await human.createTasks({ tasks: [{ title: "Schema" }, { title: "API", depends_on: ["WEB-1"] }] });
    let ready = await human.queryTasks({ ready_only: true });
    expect(ready.tasks.map((t) => t.ref)).toEqual(["WEB-1"]);
    expect(await codeOf(agentA.claimTask({ task: "WEB-2" }))).toBe("BLOCKED");
    expect(await codeOf(human.setDependency({ task: "WEB-1", depends_on: "WEB-2" }))).toBe("VALIDATION");

    await human.updateTask({ task: "WEB-1", status: "done" });
    ready = await human.queryTasks({ ready_only: true });
    expect(ready.tasks.map((t) => t.ref)).toEqual(["WEB-2"]);
  });

  it("blocks subtasks of a blocked parent", async () => {
    await human.createTasks({ tasks: [{ title: "Schema" }, { title: "API", depends_on: ["WEB-1"], subtasks: [{ title: "Routes", subtasks: [{ title: "Auth route" }] }] }] });
    const all = await human.queryTasks({});
    expect(all.tasks.filter((t) => t.blocked).map((t) => t.ref).sort()).toEqual(["WEB-2", "WEB-3", "WEB-4"]);
    expect((await human.queryTasks({ ready_only: true })).tasks.map((t) => t.ref)).toEqual(["WEB-1"]);
    await human.updateTask({ task: "WEB-1", status: "done" });
    expect((await human.queryTasks({ ready_only: true })).tasks.map((t) => t.ref)).toEqual(["WEB-4"]);
  });

  it("treats parents with open subtasks as not ready", async () => {
    await human.createTasks({ tasks: [{ title: "Epic", subtasks: [{ title: "Leaf" }] }] });
    expect((await human.queryTasks({ ready_only: true })).tasks.map((t) => t.ref)).toEqual(["WEB-2"]);
  });
});

describe("claiming", () => {
  it("gives parallel agents different tasks, by priority", async () => {
    await human.createTasks({ tasks: [{ title: "Low", priority: "low" }, { title: "Urgent", priority: "urgent" }] });
    const a = await agentA.claimTask({});
    const b = await agentB.claimTask({});
    expect(a.claimed?.ref).toBe("WEB-2");
    expect(b.claimed?.ref).toBe("WEB-1");
    expect(a.claimed?.status).toBe("In Progress");
    expect(a.claimed?.lease?.owner).toBe("claude-a");
    expect(a.claimed?.assignees).toContain("claude-a");
    expect((await agentA.claimTask({})).claimed).toBeNull();
  });

  it("respects other agents' leases unless forced, and supports release with hand-off", async () => {
    await human.createTasks({ tasks: [{ title: "Only" }] });
    await agentA.claimTask({ task: "WEB-1" });
    expect(await codeOf(agentB.claimTask({ task: "WEB-1" }))).toBe("CONFLICT");
    expect(await codeOf(agentB.releaseTask({ task: "WEB-1" }))).toBe("CONFLICT");

    const released = await agentA.releaseTask({ task: "WEB-1", status: "review", comment: "Ready for a look" });
    expect(released.lease).toBeNull();
    expect(released.status).toBe("In Review");
    expect(released.comments.at(-1)).toMatchObject({ kind: "progress", body: "Ready for a look" });

    const forced = await agentB.claimTask({ task: "WEB-1", force: true });
    expect(forced.claimed?.lease?.owner).toBe("claude-b");
  });

  it("clears the lease when a task is closed", async () => {
    await human.createTasks({ tasks: [{ title: "Only" }] });
    await agentA.claimTask({});
    const t = await agentA.updateTask({ task: "WEB-1", status: "done" });
    expect(t.lease).toBeNull();
  });
});

describe("activity", () => {
  it("supports cursor-based catch-up", async () => {
    const first = await human.getActivity({});
    await agentA.createTasks({ tasks: [{ title: "New" }] });
    const next = await human.getActivity({ since: first.cursor! });
    expect(next.entries).toHaveLength(1);
    expect(next.entries[0]).toMatchObject({ actor: "claude-a", action: "created", task_ref: "WEB-1" });
    expect((await human.getActivity({ since: next.cursor! })).entries).toHaveLength(0);
  });
});

describe("agent personas", () => {
  it("attributes actions to a registered persona and records the real connection as via", async () => {
    await agentA.registerAgent({ id: "reviewer", display_name: "Reviewer", description: "Reviews finished work" });
    await human.createTasks({ tasks: [{ title: "Feature" }] });
    const reviewer = await agentA.actingAs("Reviewer");
    expect(reviewer.actor).toMatchObject({ id: "reviewer", kind: "agent", display_name: "Reviewer" });

    const c = await reviewer.addComment({ task: "WEB-1", body: "LGTM", kind: "result" });
    expect(c).toMatchObject({ author: "reviewer", author_kind: "agent", via: "claude-a" });

    const t = await reviewer.updateTask({ task: "WEB-1", status: "done" });
    const last = t.recent_activity.at(-1)!;
    expect(last).toMatchObject({ actor: "reviewer", via: "claude-a" });
    expect(last.summary.startsWith("Reviewer updated WEB-1")).toBe(true);

    const actors = await human.listActors();
    expect(actors.find((a) => a.id === "reviewer")).toMatchObject({ kind: "agent", description: "Reviews finished work" });
  });

  it("acting as yourself or nothing is a no-op", async () => {
    expect(await agentA.actingAs(undefined)).toBe(agentA);
    expect(await agentA.actingAs("claude-a")).toBe(agentA);
  });

  it("refuses unknown personas and humans, with a hint", async () => {
    try {
      await agentA.actingAs("reviwer");
      expect.unreachable();
    } catch (e) {
      expect((e as TaskerError).code).toBe("NOT_FOUND");
      expect((e as TaskerError).hint).toContain("register_agent");
    }
    expect(await codeOf(agentA.actingAs("elly"))).toBe("VALIDATION");
    expect(await codeOf(agentA.registerAgent({ id: "elly", display_name: "Fake Elly" }))).toBe("CONFLICT");
  });

  it("claims leases for the persona, not the connection", async () => {
    await agentA.registerAgent({ id: "planner", display_name: "Planner" });
    await human.createTasks({ tasks: [{ title: "Plan Q1" }] });
    const res = await (await agentA.actingAs("planner")).claimTask({});
    expect(res.claimed?.lease?.owner).toBe("planner");
    expect(res.claimed?.assignees).toEqual(["planner"]);
  });
});

describe("access tokens", () => {
  it("authenticates as the token's actor and stores only a hash", async () => {
    const issued = await human.createToken({ actor: "alice", display_name: "Alice", label: "laptop" });
    expect(issued.token).toMatch(/^scf_/);
    const alice = await human.authenticate(issued.token);
    expect(alice?.actor).toMatchObject({ id: "alice", kind: "human", display_name: "Alice" });
    const c = await alice!.createTasks({ tasks: [{ title: "From Alice" }] });
    expect((await human.getTask({ task: c.created[0]!.ref })).created_by).toBe("alice");
    const raw = await human.db.selectFrom("api_tokens").selectAll().executeTakeFirstOrThrow();
    expect(raw.token_hash).not.toContain(issued.token);
    expect(await human.authenticate("scf_wrong")).toBeNull();
    expect(await human.authenticate("garbage")).toBeNull();
  });

  it("revokes tokens and refuses kind changes for real actors", async () => {
    const t = await human.createToken({ actor: "ci-bot", kind: "agent" });
    expect((await human.listTokens()).map((x) => x.actor)).toEqual(["ci-bot"]);
    expect(await human.revokeTokens({ id: t.id })).toBe(1);
    expect(await human.authenticate(t.token)).toBeNull();
    expect(await human.listTokens()).toEqual([]);
    expect(await codeOf(human.revokeTokens({ id: t.id }))).toBe("NOT_FOUND");
    expect(await codeOf(human.createToken({ actor: "elly", kind: "agent" }))).toBe("CONFLICT");
  });
});

describe("playbooks", () => {
  it("resolves space override, then instance override, then built-in", async () => {
    await human.createSpace({ name: "Docs", key: "DOC" });
    const builtin = await human.getPlaybook("review", "WEB");
    expect(builtin).toMatchObject({ source: "builtin", space: null, updated_by: null });

    await human.setPlaybook({ name: "review", body: "Instance review rules." });
    expect(await human.getPlaybook("review", "WEB")).toMatchObject({ source: "instance", body: "Instance review rules.", updated_by: "elly" });

    await human.setPlaybook({ name: "review", space: "web", body: "WEB review rules." });
    expect(await human.getPlaybook("review", "WEB")).toMatchObject({ source: "space", space: "WEB", body: "WEB review rules." });
    expect((await human.getPlaybook("review", "DOC")).source).toBe("instance");
    expect((await human.getPlaybook("review")).source).toBe("instance");
    expect((await human.getPlaybook("plan", "WEB")).source).toBe("builtin");

    // Updating an existing override replaces it rather than adding a row.
    await human.setPlaybook({ name: "review", space: "WEB", body: "WEB review rules v2." });
    const { overrides } = await human.listPlaybooks();
    expect(overrides.map((o) => `${o.name}@${o.scope}`)).toEqual(["review@instance", "review@WEB"]);
  });

  it("resets overrides one level at a time and logs old and new text", async () => {
    await human.setPlaybook({ name: "plan", body: "Instance plan." });
    await human.setPlaybook({ name: "plan", space: "WEB", body: "WEB plan." });

    expect((await human.resetPlaybook({ name: "plan", space: "WEB" })).body).toBe("Instance plan.");
    expect((await human.resetPlaybook({ name: "plan" })).source).toBe("builtin");
    expect(await codeOf(human.resetPlaybook({ name: "plan" }))).toBe("NOT_FOUND");

    const log = (await human.getActivity({ limit: 10 })).entries.filter((e) => e.action.startsWith("playbook_"));
    expect(log.map((e) => e.action)).toEqual(["playbook_updated", "playbook_updated", "playbook_reset", "playbook_reset"]);
    const webSet = log[1]!;
    expect(webSet.space).toBe("WEB");
    expect(webSet.changes?.body).toEqual(["Instance plan.", "WEB plan."]);
    expect(log[2]!.changes?.body).toEqual(["WEB plan.", "Instance plan."]);
  });

  it("validates names and bodies with hints", async () => {
    try {
      await human.getPlaybook("triage");
      expect.unreachable();
    } catch (e) {
      expect((e as TaskerError).code).toBe("VALIDATION");
      expect((e as TaskerError).hint).toContain("plan, review");
    }
    expect(await codeOf(human.setPlaybook({ name: "plan", body: "   " }))).toBe("VALIDATION");
    expect(await codeOf(human.setPlaybook({ name: "plan", space: "NOPE", body: "x" }))).toBe("NOT_FOUND");
  });
});

describe("process surfaced to agents", () => {
  it("shows customised conventions in get_task and get_overview, and nothing for defaults", async () => {
    const { created } = await human.createTasks({ space: "WEB", tasks: [{ title: "Landing page" }] });
    const ref = created[0]!.ref;
    expect((await human.getTask(ref)).process).toBeUndefined();
    expect((await human.getOverview()).process).toBeUndefined();

    await human.setPlaybook({ name: "review", body: "Instance review." });
    expect((await human.getTask(ref)).process).toEqual({ review: "Instance review.", source: "instance" });

    await human.setPlaybook({ name: "review", space: "WEB", body: "WEB: screenshots required." });
    await human.setPlaybook({ name: "plan", space: "WEB", body: "WEB: small tasks." });
    expect((await agentA.getTask(ref)).process).toEqual({ review: "WEB: screenshots required.", source: "space" });

    const ov = await agentA.getOverview();
    expect(ov.process).toEqual({ review: "Instance review." });
    expect(ov.spaces.find((s) => s.key === "WEB")?.process).toEqual({ review: "WEB: screenshots required.", plan: "WEB: small tasks." });
  });
});
