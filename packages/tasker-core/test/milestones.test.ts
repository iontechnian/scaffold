// SCAFF-3: a list can be a milestone, with a due date and progress over its top-level tasks.
import type { Kysely } from "kysely";
import { Migrator } from "kysely/migration";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDatabase, resolveDatabaseUrl } from "@scaffold/platform-core";
import { TaskerService } from "../src/index.js";
import { migrations } from "../src/db/migrations/index.js";
import { freshDatabase, sharedTestDatabase } from "./db.js";

let human: TaskerService;
let agent: TaskerService;
let dropDb: () => Promise<void>;

beforeEach(async () => {
  const fresh = await freshDatabase();
  dropDb = fresh.drop;
  human = await TaskerService.open({ databaseUrl: fresh.url, actor: { id: "elly", kind: "human" } });
  agent = await human.as({ id: "claude-a", kind: "agent" });
  await human.createSpace({ name: "Website", key: "WEB", lists: ["General", "Launch"] });
});

afterEach(async () => {
  await human.close();
  await dropDb();
});

const summaries = async () => (await human.getActivity({ space: "WEB" })).entries.map((e) => e.summary);

describe("migration tasker/0013_list_milestones", () => {
  it("leaves lists created before it plain, without a due date", async () => {
    const shared = await sharedTestDatabase();
    try {
      const db: Kysely<any> = await createDatabase<any>(resolveDatabaseUrl(shared.url));
      try {
        const before = Object.fromEntries(Object.entries(migrations).filter(([name]) => name !== "tasker/0013_list_milestones"));
        const migrator = new Migrator({
          db,
          provider: { getMigrations: async () => before },
          migrationTableName: "tasker_migrations",
          migrationLockTableName: "tasker_migrations_lock",
          allowUnorderedMigrations: true,
        });
        const { error } = await migrator.migrateToLatest();
        if (error) throw error;
        const ts = "2026-12-01T12:00:00.000Z";
        await db.insertInto("spaces").values({ id: "spc_old", key: "OLD", name: "Old", description: null, next_task_number: 1, created_at: ts, updated_at: ts, archived_at: null }).execute();
        await db.insertInto("lists").values({ id: "lst_old", space_id: "spc_old", name: "General", description: null, position: 0, created_at: ts, updated_at: ts, archived_at: null }).execute();
      } finally {
        await db.destroy();
      }
      const svc = await TaskerService.open({ databaseUrl: shared.url, actor: { id: "elly", kind: "human" } });
      try {
        const space = await svc.getSpace("OLD");
        expect(space.lists[0]).toMatchObject({ id: "lst_old", milestone: false, due_at: null });
        expect(space.lists[0]).not.toHaveProperty("progress");
        const made = await svc.services.lists.updateList({ list: "lst_old", milestone: true, due_at: "2026-12-20" });
        expect(made).toMatchObject({ milestone: true, due_at: "2026-12-20T00:00:00.000Z", progress: { done: 0, total: 0 } });
      } finally {
        await svc.close();
      }
    } finally {
      await shared.drop();
    }
  });
});

describe("milestones", () => {
  it("shows plain lists with milestone false, no due date and no progress", async () => {
    const space = await human.getSpace("WEB");
    for (const l of space.lists) {
      expect(l).toMatchObject({ milestone: false, due_at: null });
      expect(l).not.toHaveProperty("progress");
    }
  });

  it("makes a list a milestone with a due date and back, from update_list, and logs it in words", async () => {
    const made = await agent.services.lists.updateList({ list: "WEB/Launch", milestone: true, due_at: "2026-12-20", description: "Ship the site" });
    expect(made).toMatchObject({ name: "Launch", milestone: true, due_at: "2026-12-20T00:00:00.000Z", description: "Ship the site", progress: { done: 0, total: 0 } });

    const moved = await agent.services.lists.updateList({ list: "WEB/Launch", due_at: "2026-12-24" });
    expect(moved.due_at).toBe("2026-12-24T00:00:00.000Z");
    await agent.services.lists.updateList({ list: "WEB/Launch", due_at: null });

    const plain = await agent.services.lists.updateList({ list: "WEB/Launch", milestone: false });
    expect(plain).toMatchObject({ milestone: false, due_at: null });
    expect(plain).not.toHaveProperty("progress");

    const s = await summaries();
    expect(s).toContain('claude-a made list "Launch" in WEB a milestone, due 2026-12-20; description edited');
    expect(s).toContain('claude-a set the due date of list "Launch" in WEB to 2026-12-24');
    expect(s).toContain('claude-a cleared the due date of list "Launch" in WEB');
    expect(s).toContain('claude-a made milestone "Launch" in WEB a plain list');
  });

  it("records nothing when the milestone fields don't change", async () => {
    await agent.services.lists.updateList({ list: "WEB/Launch", milestone: true });
    const count = (await summaries()).length;
    await agent.services.lists.updateList({ list: "WEB/Launch", milestone: true, due_at: null });
    expect((await summaries()).length).toBe(count);
  });

  it("creates a milestone with a due date", async () => {
    const list = await agent.services.lists.createList({ space: "WEB", name: "Beta", milestone: true, due_at: "2027-01-15" });
    expect(list).toMatchObject({ milestone: true, due_at: "2027-01-15T00:00:00.000Z", progress: { done: 0, total: 0 } });
    expect(await summaries()).toContain('claude-a created milestone "Beta" in WEB, due 2027-01-15');
  });

  it("refuses a due date that isn't a date", async () => {
    await expect(agent.services.lists.updateList({ list: "WEB/Launch", due_at: "soon" })).rejects.toMatchObject({ code: "VALIDATION" });
  });

  it("counts top-level, non-archived tasks: done of total, cancelled in neither", async () => {
    await human.services.lists.updateList({ list: "WEB/Launch", milestone: true });
    const { created } = await human.services.taskWrites.createTasks({
      space: "WEB",
      list: "Launch",
      tasks: [
        { title: "Done one", status: "done" },
        { title: "Done two", status: "done" },
        { title: "Open", subtasks: [{ title: "Sub done", status: "done" }, { title: "Sub open" }] },
        { title: "In progress", status: "in_progress" },
        { title: "Cancelled", status: "cancelled" },
        { title: "Archived done", status: "done" },
        { title: "Archived open" },
      ],
    });
    for (const t of created.filter((c) => c.title.startsWith("Archived"))) await human.services.taskWrites.updateTask({ task: t.ref, archived: true });
    // A task in another list doesn't count.
    await human.services.taskWrites.createTasks({ space: "WEB", list: "General", tasks: [{ title: "Elsewhere", status: "done" }] });

    const expected = { done: 2, total: 4 };
    expect((await human.services.lists.updateList({ list: "WEB/Launch" })).progress).toEqual(expected);
    const space = await human.getSpace("WEB");
    expect(space.lists.find((l) => l.name === "Launch")!.progress).toEqual(expected);
    expect(space.lists.find((l) => l.name === "General")).not.toHaveProperty("progress");
    const listed = await human.services.lists.listLists({ space: "WEB" });
    expect(listed.find((l) => l.name === "Launch")!.progress).toEqual(expected);
    const overview = await human.getOverview();
    expect(overview.spaces[0]!.lists.find((l) => l.name === "Launch")).toMatchObject({ milestone: true, due_at: null, progress: expected });
  });

  it("keeps progress on a milestone inside a folder", async () => {
    await human.services.folders.createFolder({ space: "WEB", name: "Releases" });
    await human.services.lists.updateList({ list: "WEB/Launch", milestone: true, folder: "Releases" });
    await human.services.taskWrites.createTasks({ space: "WEB", list: "Launch", tasks: [{ title: "A", status: "done" }, { title: "B" }] });
    const space = await human.getSpace("WEB");
    expect(space.folders![0]!.lists[0]).toMatchObject({ name: "Launch", milestone: true, progress: { done: 1, total: 2 } });
    const folders = await human.services.folders.listFolders({ space: "WEB" });
    expect(folders[0]!.lists[0]!.progress).toEqual({ done: 1, total: 2 });
  });
});
