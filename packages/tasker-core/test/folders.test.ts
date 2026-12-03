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
  await human.createSpace({ name: "Website", key: "WEB", lists: ["General", "Backlog"] });
});

afterEach(async () => {
  await human.close();
  await dropDb();
});

const errorOf = async (p: Promise<unknown>): Promise<TaskerError> => {
  try {
    await p;
  } catch (e) {
    return e as TaskerError;
  }
  throw new Error("expected the call to fail");
};

const titles = (r: { tasks: { title: string }[] }) => r.tasks.map((t) => t.title).sort();

describe("folders", () => {
  it("leaves a space without folders exactly as before", async () => {
    const space = await human.getSpace("WEB");
    expect(space).not.toHaveProperty("folders");
    expect(space.lists.map((l) => l.name)).toEqual(["General", "Backlog"]);
    expect(space.lists[0]).not.toHaveProperty("folder");
    const overview = await human.getOverview();
    expect(overview.spaces[0]).not.toHaveProperty("folders");
  });

  it("creates a folder and a list inside it; the space shows the tree", async () => {
    const folder = await agent.services.folders.createFolder({ space: "WEB", name: "Releases", description: "One list per release" });
    expect(folder).toMatchObject({ space: "WEB", name: "Releases", description: "One list per release", lists: [] });
    expect(folder.id).toMatch(/^fol_/);

    const list = await agent.services.lists.createList({ space: "WEB", name: "v1.0", folder: "releases" });
    expect(list.folder).toEqual({ id: folder.id, name: "Releases" });

    const space = await human.getSpace("WEB");
    expect(space.lists.map((l) => l.name)).toEqual(["General", "Backlog"]);
    expect(space.folders).toHaveLength(1);
    expect(space.folders![0]).toMatchObject({ name: "Releases", lists: [{ name: "v1.0", open_tasks: 0, folder: { name: "Releases" } }] });
    const overview = await human.getOverview();
    expect(overview.spaces[0]!.folders![0]!.lists.map((l) => l.name)).toEqual(["v1.0"]);

    const activity = await human.getActivity({ space: "WEB" });
    const summaries = activity.entries.map((e) => e.summary);
    expect(summaries).toContain('claude-a created folder "Releases" in WEB');
    expect(summaries).toContain('claude-a created list "v1.0" in WEB (folder "Releases")');
  });

  it("moves a list into a folder and out again, and renames it", async () => {
    await agent.services.folders.createFolder({ space: "WEB", name: "Archive area" });
    const moved = await agent.services.lists.updateList({ list: "WEB/Backlog", folder: "Archive area" });
    expect(moved.folder?.name).toBe("Archive area");
    expect((await human.getSpace("WEB")).lists.map((l) => l.name)).toEqual(["General"]);

    const out = await agent.services.lists.updateList({ space: "WEB", list: "backlog", folder: null, name: "Icebox" });
    expect(out).not.toHaveProperty("folder");
    expect(out.name).toBe("Icebox");
    const space = await human.getSpace("WEB");
    expect(space.lists.map((l) => l.name)).toEqual(["General", "Icebox"]);
    expect(space.folders![0]!.lists).toEqual([]);

    const summaries = (await human.getActivity({ space: "WEB" })).entries.map((e) => e.summary);
    expect(summaries).toContain('claude-a moved list "Backlog" in WEB into folder "Archive area"');
    expect(summaries.some((s) => s.startsWith('claude-a updated list "Backlog" in WEB:'))).toBe(true);

    const dup = await errorOf(agent.services.lists.updateList({ list: "WEB/Icebox", name: "general" }));
    expect(dup.code).toBe("CONFLICT");
  });

  it("filters query_tasks and claim_task by folder", async () => {
    await agent.services.folders.createFolder({ space: "WEB", name: "Releases" });
    await agent.services.lists.createList({ space: "WEB", name: "v1.0", folder: "Releases" });
    await agent.services.lists.createList({ space: "WEB", name: "v2.0", folder: "Releases" });
    await agent.createTasks({ space: "WEB", list: "v1.0", tasks: [{ title: "Ship one" }] });
    await agent.createTasks({ space: "WEB", list: "v2.0", tasks: [{ title: "Ship two" }] });
    await agent.createTasks({ space: "WEB", list: "General", tasks: [{ title: "Elsewhere" }] });

    expect(titles(await agent.queryTasks({ space: "WEB", folder: "releases" }))).toEqual(["Ship one", "Ship two"]);
    expect(titles(await agent.queryTasks({ folder: "WEB/Releases" }))).toEqual(["Ship one", "Ship two"]);
    expect(titles(await agent.queryTasks({ space: "WEB", folder: "Releases", list: "v2.0" }))).toEqual(["Ship two"]);

    const claimed = await agent.services.claims.claimTask({ space: "WEB", folder: "Releases" });
    expect(["Ship one", "Ship two"]).toContain(claimed.claimed?.title);
  });

  it("rejects ambiguous and unknown folder names with hints", async () => {
    await human.createSpace({ name: "Mobile", key: "MOB" });
    await agent.services.folders.createFolder({ space: "WEB", name: "Releases" });
    await agent.services.folders.createFolder({ space: "MOB", name: "releases" });

    const ambiguous = await errorOf(agent.queryTasks({ folder: "Releases" }));
    expect(ambiguous.code).toBe("AMBIGUOUS");
    expect(ambiguous.hint).toContain("KEY/Folder name");

    const missing = await errorOf(agent.services.lists.createList({ space: "WEB", name: "x", folder: "Nope" }));
    expect(missing.code).toBe("NOT_FOUND");
    expect(missing.hint).toContain("Releases (fol_");

    const dup = await errorOf(agent.services.folders.createFolder({ space: "WEB", name: "RELEASES" }));
    expect(dup.code).toBe("CONFLICT");
    // A folder id from another space doesn't resolve within this one.
    const mob = (await human.getSpace("MOB")).folders![0]!;
    expect((await errorOf(agent.services.lists.updateList({ list: "WEB/General", folder: mob.id }))).code).toBe("NOT_FOUND");
  });

  it("archiving hides the folder and its lists; tasks stay reachable; restoring brings them back", async () => {
    await agent.services.folders.createFolder({ space: "WEB", name: "Old" });
    await agent.services.lists.createList({ space: "WEB", name: "Legacy", folder: "Old" });
    const [task] = (await agent.createTasks({ space: "WEB", list: "Legacy", tasks: [{ title: "Old work" }] })).created;

    const archived = await agent.services.folders.updateFolder({ space: "WEB", folder: "Old", archived: true });
    expect(archived.archived).toBe(true);
    const space = await human.getSpace("WEB");
    expect(space.folders).toEqual([]);
    expect(space.lists.map((l) => l.name)).toEqual(["General", "Backlog"]);
    expect((await agent.getTask({ task: task!.ref })).title).toBe("Old work");
    expect(titles(await agent.queryTasks({ space: "WEB", folder: "Old" }))).toEqual(["Old work"]);

    const into = await errorOf(agent.services.lists.updateList({ list: "WEB/General", folder: "Old" }));
    expect(into.code).toBe("VALIDATION");
    expect(into.hint).toContain("archived: false");
    const again = await errorOf(agent.services.folders.createFolder({ space: "WEB", name: "old" }));
    expect(again.hint).toContain("Restore it");

    await agent.services.folders.updateFolder({ space: "WEB", folder: "Old", archived: false, name: "Older" });
    const restored = await human.getSpace("WEB");
    expect(restored.folders!.map((f) => [f.name, f.lists.map((l) => l.name)])).toEqual([["Older", ["Legacy"]]]);

    const summaries = (await human.getActivity({ space: "WEB" })).entries.map((e) => e.summary);
    expect(summaries).toContain('claude-a archived folder "Old" in WEB');
  });

  it("lists a space's archived folders and lists separately from the open ones (TASKER-44)", async () => {
    await agent.services.folders.createFolder({ space: "WEB", name: "Old" });
    await agent.services.folders.createFolder({ space: "WEB", name: "Current" });
    await agent.services.lists.createList({ space: "WEB", name: "Legacy", folder: "Old" });
    await agent.services.folders.updateFolder({ space: "WEB", folder: "Old", archived: true });
    await agent.services.lists.updateList({ list: "WEB/Backlog", archived: true });

    expect((await human.services.folders.listFolders({ space: "WEB" })).map((f) => f.name)).toEqual(["Current"]);
    const archived = await human.services.folders.listFolders({ space: "web", archived: true });
    expect(archived).toMatchObject([{ name: "Old", archived: true, lists: [{ name: "Legacy" }] }]);

    // Open lists include those hidden by an archived folder; archived ones are only the lists archived themselves.
    expect((await human.services.lists.listLists({ space: "WEB" })).map((l) => l.name)).toEqual(["General", "Legacy"]);
    expect((await human.services.lists.listLists({ space: "WEB", archived: true })).map((l) => l.name)).toEqual(["Backlog"]);
  });

  it("counts a space's archived lists on its DTO, only when it has any (TASKER-44)", async () => {
    expect((await human.getSpace("WEB")).archived_lists).toBeUndefined();
    await agent.services.lists.updateList({ list: "WEB/Backlog", archived: true });
    expect((await human.getSpace("WEB")).archived_lists).toBe(1);
  });

  it("restores a list out of its archived folder in one update (TASKER-44)", async () => {
    await agent.services.folders.createFolder({ space: "WEB", name: "Old" });
    await agent.services.lists.updateList({ list: "WEB/Backlog", folder: "Old" });
    await agent.services.lists.updateList({ list: "WEB/Backlog", archived: true });
    await agent.services.folders.updateFolder({ space: "WEB", folder: "Old", archived: true });

    await agent.services.lists.updateList({ list: "WEB/Backlog", archived: false, folder: null });
    expect((await human.getSpace("WEB")).lists.map((l) => l.name)).toEqual(["General", "Backlog"]);
  });

  it("archives and restores a list with update_list", async () => {
    await agent.services.lists.updateList({ list: "WEB/Backlog", archived: true });
    expect((await human.getSpace("WEB")).lists.map((l) => l.name)).toEqual(["General"]);
    await agent.services.lists.updateList({ list: "WEB/Backlog", archived: false, description: "Later" });
    expect((await human.getSpace("WEB")).lists.find((l) => l.name === "Backlog")?.description).toBe("Later");
  });

  it("puts a task created without a list in a visible list, skipping archived folders", async () => {
    await agent.services.folders.createFolder({ space: "WEB", name: "First" });
    await agent.services.lists.updateList({ list: "WEB/General", folder: "First", position: 0 });
    await agent.services.lists.updateList({ list: "WEB/Backlog", position: 1 });
    await agent.services.folders.updateFolder({ space: "WEB", folder: "First", archived: true });

    const [task] = (await agent.createTasks({ space: "WEB", tasks: [{ title: "Where?" }] })).created;
    expect((await agent.getTask({ task: task!.ref })).list).toBe("Backlog");
  });

  it("creates a fresh default list with a free name when every list is archived", async () => {
    await agent.services.lists.updateList({ list: "WEB/General", archived: true });
    await agent.services.lists.updateList({ list: "WEB/Backlog", archived: true });

    const [task] = (await agent.createTasks({ space: "WEB", tasks: [{ title: "Orphan" }] })).created;
    expect((await agent.getTask({ task: task!.ref })).list).toBe("General 2");
    expect((await human.getSpace("WEB")).lists.map((l) => l.name)).toEqual(["General 2"]);
    // Name lookups stay unambiguous, and the archived list stays archived.
    expect((await agent.services.lists.updateList({ list: "WEB/General", description: "old" })).name).toBe("General");
    const [next] = (await agent.createTasks({ space: "WEB", tasks: [{ title: "Next" }] })).created;
    expect((await agent.getTask({ task: next!.ref })).list).toBe("General 2");
  });

  it("refuses a list id from another space when `space` is given", async () => {
    await human.createSpace({ name: "Ops", key: "OPS", lists: ["Runbooks"] });
    const ops = (await human.getSpace("OPS")).lists[0]!;
    const err = await errorOf(agent.services.lists.updateList({ space: "WEB", list: ops.id, name: "Hijacked" }));
    expect(err.code).toBe("VALIDATION");
    expect(err.message).toContain("is in OPS, not WEB");
    expect((await human.getSpace("OPS")).lists[0]!.name).toBe("Runbooks");
    // Without `space`, the id alone still works.
    expect((await agent.services.lists.updateList({ list: ops.id, description: "How-tos" })).description).toBe("How-tos");
  });

  it('accepts "KEY/name" for the same space when `space` is given', async () => {
    await agent.services.folders.createFolder({ space: "WEB", name: "Releases" });
    const updated = await agent.services.folders.updateFolder({ space: "WEB", folder: "WEB/Releases", description: "Per release" });
    expect(updated.description).toBe("Per release");
    expect((await agent.services.lists.updateList({ space: "web", list: "WEB/Backlog", folder: "web/releases" })).folder?.name).toBe("Releases");
  });
});
