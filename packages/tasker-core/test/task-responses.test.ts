import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getTaskShape, TaskerService } from "../src/index.js";
import { z } from "zod";
import { freshDatabase } from "./db.js";

let human: TaskerService;
let dropDb: () => Promise<void>;

beforeEach(async () => {
  const fresh = await freshDatabase();
  dropDb = fresh.drop;
  human = await TaskerService.open({ databaseUrl: fresh.url, actor: { id: "elly", kind: "human" } });
  await human.createSpace({ name: "Website", key: "WEB" });
});

afterEach(async () => {
  try {
    await human?.close();
  } finally {
    await dropDb?.();
    human = undefined!;
    dropDb = undefined!;
  }
});

const COMPACT_KEYS = ["assignees", "id", "lease", "parent_ref", "ref", "status", "status_category", "title", "updated_at", "version"];

describe("update_task / create_tasks response detail", () => {
  it("returns the full DTOs when no detail is given (HTTP and existing callers)", async () => {
    const { created } = await human.createTasks({ tasks: [{ title: "A" }] });
    expect(created[0]).toHaveProperty("subtasks_total");
    const t = await human.updateTask({ task: "WEB-1", status: "in_progress", comment: "Started" });
    expect(t.comments.map((c) => c.body)).toEqual(["Started"]);
    expect(t.recent_activity.length).toBeGreaterThan(0);
  });

  it("create_tasks with detail compact returns every created task, subtasks with their parent_ref", async () => {
    const { created } = await human.createTasks({
      detail: "compact",
      tasks: [{ title: "Epic", assignees: ["me"], subtasks: [{ title: "Leaf", subtasks: [{ title: "Deep" }] }] }, { title: "Solo" }],
    });
    expect(created.map((c) => Object.keys(c).sort())).toEqual(created.map(() => COMPACT_KEYS));
    expect(created.map((c) => [c.ref, c.parent_ref])).toEqual([
      ["WEB-1", null],
      ["WEB-2", "WEB-1"],
      ["WEB-3", "WEB-2"],
      ["WEB-4", null],
    ]);
    expect(created[0]).toMatchObject({ title: "Epic", status: "To Do", status_category: "todo", assignees: ["elly"], version: 1 });
  });

  it("update_task with detail compact returns the task's new state without comments or activity", async () => {
    await human.createTasks({ tasks: [{ title: "A" }] });
    const t = await human.updateTask({ task: "WEB-1", status: "in_progress", add_assignees: ["me"], comment: "Started", detail: "compact" });
    expect(Object.keys(t).sort()).toEqual(COMPACT_KEYS);
    expect(t).toMatchObject({ ref: "WEB-1", status: "In Progress", status_category: "in_progress", assignees: ["elly"], version: 2 });
    // The version it returns is the one the next optimistic update expects.
    const again = await human.updateTask({ task: "WEB-1", title: "B", expected_version: t.version, detail: "compact" });
    expect(again).toMatchObject({ title: "B", version: 3 });
    expect(again.updated_at >= t.updated_at).toBe(true);
  });

  it("detail full is the same as leaving it out", async () => {
    await human.createTasks({ tasks: [{ title: "A" }] });
    const full = await human.updateTask({ task: "WEB-1", priority: "high", detail: "full" });
    expect(full).toEqual(await human.getTask("WEB-1"));
  });
});

describe("get_task trimming", () => {
  beforeEach(async () => {
    await human.createTasks({ tasks: [{ title: "Chatty" }] });
    for (let i = 1; i <= 60; i++) await human.addComment({ task: "WEB-1", body: `c${i}` });
  });

  const bodies = async (args: Record<string, unknown>) => (await human.getTask({ task: "WEB-1", ...args })).comments.map((c) => c.body);

  it("keeps the last 50 comments and recent activity by default", async () => {
    const t = await human.getTask({ task: "WEB-1" });
    expect(t.comments).toHaveLength(50);
    expect(t.comments.at(-1)!.body).toBe("c60");
    expect(t.recent_activity.length).toBeGreaterThan(0);
  });

  it('comments: "none" | "last:N" | "all"', async () => {
    expect(await bodies({ comments: "none" })).toEqual([]);
    expect(await bodies({ comments: "last:2" })).toEqual(["c59", "c60"]);
    expect(await bodies({ comments: "last:0" })).toEqual([]);
    const all = await bodies({ comments: "all" });
    expect(all).toHaveLength(60);
    expect(all[0]).toBe("c1");
  });

  it("comments overrides comment_limit, and activity: false overrides activity_limit", async () => {
    expect(await bodies({ comments: "last:1", comment_limit: 10 })).toEqual(["c60"]);
    const t = await human.getTask({ task: "WEB-1", activity: false, activity_limit: 5 });
    expect(t.recent_activity).toEqual([]);
    expect((await human.getTask({ task: "WEB-1", activity: true, activity_limit: 1 })).recent_activity).toHaveLength(1);
  });

  it("rejects malformed comments values in the shape", () => {
    const shape = z.object(getTaskShape);
    for (const comments of ["none", "all", "last:3", "last:500"]) expect(shape.safeParse({ task: "WEB-1", comments }).success).toBe(true);
    for (const comments of ["some", "last:", "last:-1", "first:2", "ALL", "last:501", "last:9999"]) {
      expect(shape.safeParse({ task: "WEB-1", comments }).success).toBe(false);
    }
  });
});

describe("claim_task / release_task / set_dependency response detail", () => {
  beforeEach(async () => {
    await human.createTasks({ tasks: [{ title: "A", description: "Build the thing." }, { title: "B" }] });
    await human.addComment({ task: "WEB-1", body: "Earlier note" });
  });

  it("return the full DTOs when no detail is given (HTTP and existing callers)", async () => {
    const { claimed } = await human.claimTask({ task: "WEB-1" });
    expect(claimed!.comments.map((c) => c.body)).toEqual(["Earlier note"]);
    expect(claimed!.recent_activity.length).toBeGreaterThan(0);
    expect(await human.releaseTask({ task: "WEB-1" })).toEqual(await human.getTask("WEB-1"));
    const dep = await human.setDependency({ task: "WEB-2", depends_on: "WEB-1" });
    expect(dep.depends_on.map((d) => d.ref)).toEqual(["WEB-1"]);
  });

  it("claim_task with detail compact returns the compact task plus its description", async () => {
    const { claimed, message } = await human.claimTask({ task: "WEB-1", detail: "compact" });
    expect(Object.keys(claimed!).sort()).toEqual([...COMPACT_KEYS, "description"].sort());
    expect(claimed).toMatchObject({ ref: "WEB-1", description: "Build the thing.", status: "In Progress", assignees: ["elly"], version: 2, lease: { owner: "elly" } });
    expect(message).toBe("Claimed WEB-1 for 60 minutes.");
  });

  it("claim_task auto-pick with detail compact, and claimed: null when nothing is left", async () => {
    await human.claimTask({ task: "WEB-1" });
    const { claimed } = await human.claimTask({ detail: "compact" });
    expect(claimed).toMatchObject({ ref: "WEB-2", description: null, status_category: "in_progress" });
    expect((await human.claimTask({ detail: "compact" })).claimed).toBeNull();
  });

  it("release_task with detail compact, with and without a hand-off", async () => {
    await human.claimTask({ task: "WEB-1" });
    const plain = await human.releaseTask({ task: "WEB-1", detail: "compact" });
    expect(Object.keys(plain).sort()).toEqual(COMPACT_KEYS);
    expect(plain.lease).toBeNull();
    await human.claimTask({ task: "WEB-1" });
    const handed = await human.releaseTask({ task: "WEB-1", status: "review", unassign: true, comment: "Over to you", detail: "compact" });
    expect(Object.keys(handed).sort()).toEqual(COMPACT_KEYS);
    expect(handed).toMatchObject({ status_category: "review", assignees: [] });
    expect((await human.getTask("WEB-1")).comments.at(-1)!.body).toBe("Over to you");
  });

  it("set_dependency with detail compact returns the dependent task", async () => {
    const t = await human.setDependency({ task: "WEB-2", depends_on: "WEB-1", detail: "compact" });
    expect(Object.keys(t).sort()).toEqual(COMPACT_KEYS);
    expect(t.ref).toBe("WEB-2");
    expect((await human.getTask("WEB-2")).depends_on.map((d) => d.ref)).toEqual(["WEB-1"]);
    expect(await human.setDependency({ task: "WEB-2", depends_on: "WEB-1", remove: true, detail: "full" })).toMatchObject({ depends_on: [] });
  });
});

describe("removing the last assignee", () => {
  it("works on every dialect (Postgres rejected the old NUL sentinel)", async () => {
    await human.createTasks({ tasks: [{ title: "A", assignees: ["me"] }] });
    expect((await human.updateTask({ task: "WEB-1", remove_assignees: ["me"], detail: "compact" })).assignees).toEqual([]);
  });
});
