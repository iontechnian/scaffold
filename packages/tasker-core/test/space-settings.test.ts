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

const names = async () => (await human.getSpace("WEB")).statuses.map((s) => s.name);
const lastActivity = async () => (await human.getActivity({ space: "WEB", limit: 1 })).entries[0]!;

describe("updateSpace", () => {
  it("renames and describes a space, keeping its key, and logs it", async () => {
    const s = await human.updateSpace({ space: "WEB", name: "Marketing site", description: "  Public website. Copy changes need review.  " });
    expect(s.key).toBe("WEB");
    expect(s.name).toBe("Marketing site");
    expect(s.description).toBe("Public website. Copy changes need review.");
    const a = await lastActivity();
    expect(a.action).toBe("space_updated");
    expect(a.summary).toContain("name Website → Marketing site");
    // An empty description clears it.
    expect((await human.updateSpace({ space: "WEB", description: "" })).description).toBeNull();
  });

  it("archives and unarchives: archived spaces leave listings and the overview", async () => {
    await human.createSpace({ name: "Infra", key: "INF" });
    const archived = await human.updateSpace({ space: "INF", archived: true });
    expect(archived.archived).toBe(true);
    expect((await human.listSpaces()).map((s) => s.key)).toEqual(["WEB"]);
    expect((await human.getOverview()).spaces.map((s) => s.key)).toEqual(["WEB"]);
    expect((await human.listSpaces({ include_archived: true })).map((s) => s.key)).toEqual(["INF", "WEB"]);
    expect((await human.getActivity({ space: "INF", limit: 1 })).entries[0]!.action).toBe("space_archived");

    const back = await human.updateSpace({ space: "INF", archived: false });
    expect(back.archived).toBeUndefined();
    expect((await human.listSpaces()).map((s) => s.key)).toEqual(["INF", "WEB"]);
    expect((await human.getActivity({ space: "INF", limit: 1 })).entries[0]!.action).toBe("space_unarchived");
  });

  it("does nothing (and logs nothing) when nothing changes", async () => {
    const before = await lastActivity();
    await human.updateSpace({ space: "WEB", name: "Website" });
    expect((await lastActivity()).id).toBe(before.id);
  });
});

describe("statuses", () => {
  it("creates a status at a position with a description, logged", async () => {
    const s = await human.createStatus({ space: "WEB", name: "In QA", category: "review", description: "Waiting for a manual test.", position: 3 });
    expect(s.statuses.map((x) => x.name)).toEqual(["Backlog", "To Do", "In Progress", "In QA", "In Review", "Done", "Cancelled"]);
    expect(s.statuses.map((x) => x.position)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    const qa = s.statuses.find((x) => x.name === "In QA")!;
    expect(qa.description).toBe("Waiting for a manual test.");
    expect(qa.color).toBe("#a855f7"); // category default
    expect((await lastActivity()).action).toBe("status_created");
  });

  it("keeps status names unique per space, ignoring case", async () => {
    const e = await errorOf(human.createStatus({ space: "WEB", name: "done", category: "done" }));
    expect(e.code).toBe("CONFLICT");
    expect(e.hint).toBeTruthy();
    expect((await errorOf(human.updateStatus({ space: "WEB", status: "To Do", name: "IN PROGRESS" }))).code).toBe("CONFLICT");
    // Changing only the case of its own name is fine.
    const s = await human.updateStatus({ space: "WEB", status: "to do", name: "TO DO" });
    expect(s.statuses[1]!.name).toBe("TO DO");
  });

  it("renames, recolours, describes and moves a status", async () => {
    const s = await human.updateStatus({ space: "WEB", status: "In Review", name: "Review", color: "#123456", description: "A human checks the PR.", position: 0 });
    expect(s.statuses[0]).toMatchObject({ name: "Review", color: "#123456", description: "A human checks the PR.", category: "review", position: 0 });
    const a = await lastActivity();
    expect(a.action).toBe("status_updated");
    expect(a.summary).toContain('updated status "In Review"');
  });

  it("existing tasks follow a renamed status", async () => {
    await human.createTasks({ space: "WEB", tasks: [{ title: "A", status: "In Review" }] });
    await human.updateStatus({ space: "WEB", status: "In Review", name: "Review" });
    expect((await human.getTask("WEB-1")).status).toBe("Review");
  });

  it("reorders statuses, and category shortcuts resolve to the first status in the category", async () => {
    // (A status *named* like a category, e.g. "Done", still wins over the category; use in_progress here.)
    await human.createStatus({ space: "WEB", name: "Coding", category: "in_progress" });
    await human.createTasks({ space: "WEB", tasks: [{ title: "A" }, { title: "B" }] });
    expect((await human.updateTask({ task: "WEB-1", status: "in_progress" })).status).toBe("In Progress");

    const order = ["Backlog", "To Do", "Coding", "In Progress", "In Review", "Done", "Cancelled"];
    const s = await human.reorderStatuses({ space: "WEB", order });
    expect(s.statuses.map((x) => x.name)).toEqual(order);
    expect((await lastActivity()).action).toBe("statuses_reordered");

    expect((await human.updateTask({ task: "WEB-2", status: "in_progress" })).status).toBe("Coding");
    // claim_task moves todo work into the first in_progress status, too.
    await human.createTasks({ space: "WEB", tasks: [{ title: "C" }] });
    expect((await human.claimTask({ task: "WEB-3" })).claimed!.status).toBe("Coding");
  });

  it("rejects an incomplete or duplicated order", async () => {
    expect((await errorOf(human.reorderStatuses({ space: "WEB", order: ["Done", "To Do"] }))).code).toBe("VALIDATION");
    const all = await names();
    expect((await errorOf(human.reorderStatuses({ space: "WEB", order: [...all.slice(1), all[1]!] }))).code).toBe("VALIDATION");
    expect((await errorOf(human.reorderStatuses({ space: "WEB", order: [...all.slice(1), "Nope"] }))).code).toBe("NOT_FOUND");
  });

  it("keeps at least one todo, in_progress and done status", async () => {
    for (const status of ["To Do", "In Progress", "Done"]) {
      const del = await errorOf(human.deleteStatus({ space: "WEB", status }));
      expect(del.code).toBe("VALIDATION");
      expect(del.message).toContain("must keep at least one");
      const recat = await errorOf(human.updateStatus({ space: "WEB", status, category: "backlog" }));
      expect(recat.code).toBe("VALIDATION");
    }
    // With a second done status, either one can go.
    await human.createStatus({ space: "WEB", name: "Shipped", category: "done" });
    await human.deleteStatus({ space: "WEB", status: "Done" });
    expect(await names()).toEqual(["Backlog", "To Do", "In Progress", "In Review", "Cancelled", "Shipped"]);
    // "done" still resolves, now to the remaining done status.
    await human.createTasks({ space: "WEB", tasks: [{ title: "A" }] });
    expect((await human.updateTask({ task: "WEB-1", status: "done" })).status).toBe("Shipped");
  });

  it("deletes an unused status and renumbers positions, logged", async () => {
    const s = await human.deleteStatus({ space: "WEB", status: "Backlog" });
    expect(s.statuses.map((x) => x.position)).toEqual([0, 1, 2, 3, 4]);
    const a = await lastActivity();
    expect(a.action).toBe("status_deleted");
    expect(a.summary).toBe('elly deleted status "Backlog" from WEB');
  });

  it("requires move_to when tasks use the status, then moves them (archived ones too) and logs each", async () => {
    await human.createTasks({ space: "WEB", tasks: [{ title: "A", status: "In Review" }, { title: "B", status: "In Review" }] });
    await human.updateTask({ task: "WEB-2", archived: true });

    const e = await errorOf(human.deleteStatus({ space: "WEB", status: "In Review" }));
    expect(e.code).toBe("VALIDATION");
    expect(e.message).toContain("2 tasks use");
    expect(e.hint).toContain("move_to");
    expect((await errorOf(human.deleteStatus({ space: "WEB", status: "In Review", move_to: "In Review" }))).code).toBe("NOT_FOUND");

    await agent.deleteStatus({ space: "WEB", status: "In Review", move_to: "in progress" });
    expect(await names()).not.toContain("In Review");
    for (const ref of ["WEB-1", "WEB-2"]) {
      const t = await human.getTask(ref);
      expect(t.status).toBe("In Progress");
      expect(t.recent_activity.at(-1)!.summary).toContain('(status "In Review" was deleted)');
    }
    const a = await lastActivity();
    expect(a.actor).toBe("claude-a");
    expect(a.summary).toContain('moved 2 tasks to "In Progress"');
  });

  it("moving tasks into a closed status stamps completed_at; out of one clears it", async () => {
    await human.createStatus({ space: "WEB", name: "Wontfix", category: "cancelled" });
    await human.createTasks({ space: "WEB", tasks: [{ title: "A", status: "In Review" }, { title: "B", status: "Wontfix" }] });
    await human.deleteStatus({ space: "WEB", status: "In Review", move_to: "Done" });
    expect((await human.getTask("WEB-1")).completed_at).toBeTruthy();
    expect((await human.getTask("WEB-2")).completed_at).toBeTruthy();
    await human.deleteStatus({ space: "WEB", status: "Wontfix", move_to: "To Do" });
    expect((await human.getTask("WEB-2")).completed_at).toBeNull();
  });

  it("re-categorising a used status keeps completed_at consistent and logs it", async () => {
    await human.createTasks({ space: "WEB", tasks: [{ title: "A", status: "In Review" }] });
    await human.claimTask({ task: "WEB-1" }); // in_progress now, with a lease
    await human.updateTask({ task: "WEB-1", status: "In Review" });
    expect((await human.getTask("WEB-1")).completed_at).toBeNull();

    await human.updateStatus({ space: "WEB", status: "In Review", category: "done" });
    let t = await human.getTask("WEB-1");
    expect(t.status_category).toBe("done");
    expect(t.completed_at).toBeTruthy();
    expect(t.lease).toBeNull();
    const a = await lastActivity();
    expect(a.summary).toContain("category review → done");
    expect(a.summary).toContain("completion date updated on 1 task");

    await human.updateStatus({ space: "WEB", status: "In Review", category: "review" });
    t = await human.getTask("WEB-1");
    expect(t.completed_at).toBeNull();
  });

  it("gives a helpful error for unknown statuses and does not accept categories", async () => {
    const e = await errorOf(human.updateStatus({ space: "WEB", status: "review", name: "X" }));
    expect(e.code).toBe("NOT_FOUND");
    expect(e.hint).toContain('"In Review" (review)');
  });
});

describe("descriptions for agents", () => {
  it("appear in getSpace and get_overview, and are null when empty", async () => {
    await human.updateSpace({ space: "WEB", description: "The public website." });
    await human.updateStatus({ space: "WEB", status: "In Review", description: "A human reviews the PR; agents don't move tasks out of here." });

    const s = await agent.getSpace("WEB");
    expect(s.description).toBe("The public website.");
    expect(s.statuses.find((x) => x.name === "In Review")!.description).toContain("A human reviews");
    expect(s.statuses.find((x) => x.name === "Done")!.description).toBeNull();

    const ov = await agent.getOverview();
    const web = ov.spaces.find((x) => x.key === "WEB")!;
    expect(web.description).toBe("The public website.");
    expect(web.statuses.find((x) => x.name === "In Review")!.description).toContain("A human reviews");
    expect("archived" in web).toBe(false);
  });

  it("can be set when creating a space", async () => {
    const s = await human.createSpace({
      name: "Docs",
      statuses: [
        { name: "Draft", category: "todo", description: "Being written." },
        { name: "Writing", category: "in_progress" },
        { name: "Published", category: "done" },
      ],
    });
    expect(s.statuses.map((x) => x.description)).toEqual(["Being written.", null, null]);
  });
});
