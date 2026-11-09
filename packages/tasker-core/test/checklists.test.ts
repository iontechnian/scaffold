import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TaskerError, TaskerService } from "../src/index.js";
import { freshDatabase } from "./db.js";

let human: TaskerService;
let agent: TaskerService;
let dropDb: () => Promise<void>;

beforeEach(async () => {
  const fresh = await freshDatabase();
  dropDb = fresh.drop;
  human = await TaskerService.open({ databaseUrl: fresh.url, actor: { id: "elly", kind: "human" } });
  agent = await human.as({ id: "claude-a", kind: "agent" });
  await human.createSpace({ name: "Website", key: "WEB" });
  await human.createTasks({ tasks: [{ title: "Ship it" }] });
});

afterEach(async () => {
  await human.close();
  await dropDb();
});

const errorOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e as TaskerError;
  }
  throw new Error("expected an error");
};

const texts = async () => (await human.getTask("WEB-1")).checklist.map((c) => `${c.index}:${c.text}${c.checked ? "*" : ""}`);

describe("checklists", () => {
  it("adds items in order with 1-based indexes", async () => {
    const res = await agent.editChecklist({ task: "WEB-1", add: ["write code", "tests pass", "docs updated"] });
    expect(res).toMatchObject({ task: "WEB-1", done: 0, total: 3 });
    expect(res.checklist.map((c) => c.id.startsWith("chk_"))).toEqual([true, true, true]);
    expect(await texts()).toEqual(["1:write code", "2:tests pass", "3:docs updated"]);
    await agent.editChecklist({ task: "WEB-1", add: ["merged"] });
    expect(await texts()).toEqual(["1:write code", "2:tests pass", "3:docs updated", "4:merged"]);
  });

  it("checks by index and records who ticked it", async () => {
    await human.editChecklist({ task: "WEB-1", add: ["a", "b", "c"] });
    const res = await agent.editChecklist({ task: "WEB-1", check: [2] });
    expect(res.done).toBe(1);
    const item = (await human.getTask("WEB-1")).checklist[1]!;
    expect(item).toMatchObject({ text: "b", checked: true, checked_by: "claude-a" });
    expect(item.checked_at).toBeTruthy();
    // A numeric string works as an index too.
    await agent.editChecklist({ task: "WEB-1", check: ["3"] });
    expect(await texts()).toEqual(["1:a", "2:b*", "3:c*"]);
  });

  it("checks by exact text, case-insensitively when unambiguous, and by id", async () => {
    const { checklist } = await human.editChecklist({ task: "WEB-1", add: ["tests pass", "Docs updated", "release"] });
    await agent.editChecklist({ task: "WEB-1", check: ["tests pass", "docs updated", checklist[2]!.id] });
    expect(await texts()).toEqual(["1:tests pass*", "2:Docs updated*", "3:release*"]);
  });

  it("unchecks and clears who ticked it", async () => {
    await human.editChecklist({ task: "WEB-1", add: ["a", "b"], check: [] });
    await agent.editChecklist({ task: "WEB-1", check: [1, 2] });
    const res = await human.editChecklist({ task: "WEB-1", uncheck: ["a"] });
    expect(res.done).toBe(1);
    expect(res.checklist[0]).toMatchObject({ checked: false, checked_by: null, checked_at: null });
  });

  it("removes items, renames and moves, resolving indexes against the list before the call", async () => {
    await human.editChecklist({ task: "WEB-1", add: ["a", "b", "c", "d"] });
    // Index 4 still means "d" even though item 1 is removed in the same call.
    await human.editChecklist({ task: "WEB-1", remove: [1], rename: [{ item: 4, text: "D" }] });
    expect(await texts()).toEqual(["1:b", "2:c", "3:D"]);
    await human.editChecklist({ task: "WEB-1", move: [{ item: "D", position: 1 }] });
    expect(await texts()).toEqual(["1:D", "2:b", "3:c"]);
    await human.editChecklist({ task: "WEB-1", add: ["e"] });
    expect(await texts()).toEqual(["1:D", "2:b", "3:c", "4:e"]);
  });

  it("rejects unknown items with a hint listing the valid ones", async () => {
    await human.editChecklist({ task: "WEB-1", add: ["tests pass", "docs updated"] });
    const byIndex = await errorOf(agent.editChecklist({ task: "WEB-1", check: [5] }));
    expect(byIndex.code).toBe("NOT_FOUND");
    expect(byIndex.hint).toContain('1. "tests pass"');
    expect(byIndex.hint).toContain('2. "docs updated"');
    const byText = await errorOf(agent.editChecklist({ task: "WEB-1", check: ["deploy"] }));
    expect(byText.code).toBe("NOT_FOUND");
    expect(byText.hint).toContain('"tests pass"');
    // The whole call is atomic: nothing was ticked or added.
    await errorOf(agent.editChecklist({ task: "WEB-1", add: ["x"], check: [1, 9] }));
    expect(await texts()).toEqual(["1:tests pass", "2:docs updated"]);

    await human.createTasks({ tasks: [{ title: "Empty" }] });
    const empty = await errorOf(agent.editChecklist({ task: "WEB-2", check: [1] }));
    expect(empty.hint).toContain("no checklist items");
    expect((await errorOf(agent.editChecklist({ task: "WEB-1" }))).code).toBe("VALIDATION");
  });

  it("reports ambiguous text", async () => {
    await human.editChecklist({ task: "WEB-1", add: ["review", "review"] });
    const err = await errorOf(agent.editChecklist({ task: "WEB-1", check: ["review"] }));
    expect(err.code).toBe("AMBIGUOUS");
  });

  it("shows a compact summary only when the task has a checklist", async () => {
    await human.createTasks({ tasks: [{ title: "No checklist" }] });
    await human.editChecklist({ task: "WEB-1", add: ["a", "b", "c"] });
    await agent.editChecklist({ task: "WEB-1", check: [1, 3] });
    const { tasks } = await human.queryTasks({ space: "WEB", sort: "created" });
    const withList = tasks.find((t) => t.ref === "WEB-1")!;
    const without = tasks.find((t) => t.ref === "WEB-2")!;
    expect(withList.checklist).toEqual({ done: 2, total: 3 });
    expect("checklist" in without).toBe(false);
    expect((await human.getTask("WEB-2")).checklist).toEqual([]);
  });

  it("create_tasks accepts a checklist per task, including subtasks", async () => {
    const { created } = await agent.createTasks({
      tasks: [{ title: "Plan", checklist: ["tests pass", "docs updated"], subtasks: [{ title: "Sub", checklist: ["one"] }] }],
    });
    expect(created.map((t) => t.checklist)).toEqual([
      { done: 0, total: 2 },
      { done: 0, total: 1 },
    ]);
    const detail = await human.getTask(created[0]!.ref);
    expect(detail.checklist.map((c) => c.text)).toEqual(["tests pass", "docs updated"]);
  });

  it("writes one activity entry per edit with progress", async () => {
    await human.editChecklist({ task: "WEB-1", add: ["write code", "tests pass", "docs updated", "release", "announce"] });
    await agent.editChecklist({ task: "WEB-1", check: [1, 2] });
    await agent.editChecklist({ task: "WEB-1", check: ["tests pass", "release"] });
    const { entries } = await human.getActivity({ task: "WEB-1" });
    const edits = entries.filter((e) => e.action === "checklist_edited");
    expect(edits).toHaveLength(3);
    expect(edits[0]!.summary).toBe("elly added 5 items on WEB-1 (0/5)");
    expect(edits[1]!.summary).toBe('claude-a ticked "write code", "tests pass" on WEB-1 (2/5)');
    // "tests pass" was already ticked, so only "release" counts.
    expect(edits[2]!.summary).toBe('claude-a ticked "release" on WEB-1 (3/5)');
    expect(edits[2]!.changes).toEqual({ checklist: ["2/5", "3/5"] });

    // A call that changes nothing logs nothing.
    await agent.editChecklist({ task: "WEB-1", check: [1] });
    expect((await human.getActivity({ task: "WEB-1" })).entries.filter((e) => e.action === "checklist_edited")).toHaveLength(3);
  });

  it("works for personas and records via", async () => {
    await human.registerAgent({ id: "reviewer", display_name: "Reviewer" });
    await human.editChecklist({ task: "WEB-1", add: ["reviewed"] });
    const persona = await agent.actingAs("reviewer");
    await persona.editChecklist({ task: "WEB-1", check: [1] });
    expect((await human.getTask("WEB-1")).checklist[0]!.checked_by).toBe("reviewer");
    const last = (await human.getActivity({ task: "WEB-1" })).entries.at(-1)!;
    expect(last).toMatchObject({ actor: "reviewer", via: "claude-a" });
    expect(last.summary).toContain("Reviewer ticked");
  });
});
