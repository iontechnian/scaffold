import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TaskerError, TaskerService } from "../src/index.js";
import { freshDatabase } from "./db.js";

let human: TaskerService;
let bob: TaskerService;
let agent: TaskerService;
let dropDb: () => Promise<void>;

beforeEach(async () => {
  const fresh = await freshDatabase();
  dropDb = fresh.drop;
  human = await TaskerService.open({ databaseUrl: fresh.url, actor: { id: "elly", kind: "human" } });
  bob = await human.as({ id: "bob", kind: "human" });
  agent = await human.as({ id: "claude-a", kind: "agent" });
  await human.createSpace({ name: "Website", key: "WEB", lists: ["General", "Sprint 1"] });
  await human.createSpace({ name: "Infra", key: "OPS" });
  await human.createTasks({
    space: "WEB",
    tasks: [
      { title: "Fix login", priority: "urgent", tags: ["bug"], assignees: ["elly"] },
      { title: "Fix signup", priority: "high", tags: ["bug"], assignees: ["bob"] },
      { title: "Write docs", priority: "low", tags: ["docs"] },
      { title: "Old bug", tags: ["bug"], status: "done", assignees: ["elly"] },
    ],
  });
  await human.createTasks({ space: "OPS", tasks: [{ title: "Rotate keys", tags: ["bug"], assignees: ["elly"] }] });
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
const titles = (r: { tasks: { title: string }[] }) => r.tasks.map((t) => t.title).sort();

describe("saved views: CRUD", () => {
  it("creates, lists, updates and deletes views; views are shared between actors", async () => {
    const v = await human.createView({ name: " Open  bugs ", space: "web", filters: { tags: ["bug"], text: "", priority: [] } });
    expect(v).toMatchObject({ name: "Open bugs", space: "WEB", filters: { tags: ["bug"] }, position: 0, created_by: "elly" });
    expect(v.id).toMatch(/^view_/);

    const g = await bob.createView({ name: "Everything urgent", filters: { priority: ["urgent"] } });
    expect(g.space).toBeNull();
    await bob.createView({ name: "Ops bugs", space: "OPS", filters: { tags: ["bug"] } });

    // Every actor sees the same views; instance-wide first.
    expect((await agent.listViews()).map((x) => x.name)).toEqual(["Everything urgent", "Ops bugs", "Open bugs"]);
    expect((await agent.listViews({ space: "WEB" })).map((x) => x.name)).toEqual(["Everything urgent", "Open bugs"]);

    // Anyone can edit a view (no roles yet).
    const u = await bob.updateView({ view: v.id, name: "Web bugs", filters: { tags: ["bug"], assignee: "me" }, position: 5 });
    expect(u).toMatchObject({ name: "Web bugs", filters: { tags: ["bug"], assignee: "me" }, position: 5 });
    // References by name and KEY/name work too.
    expect((await human.updateView({ view: "web/web BUGS", position: 2 })).position).toBe(2);

    const d = await agent.deleteView({ view: "Everything urgent" });
    expect(d.deleted.name).toBe("Everything urgent");
    expect((await human.listViews()).map((x) => x.name)).toEqual(["Ops bugs", "Web bugs"]);
    expect((await errorOf(human.deleteView({ view: d.deleted.id }))).code).toBe("NOT_FOUND");
  });

  it("rejects duplicate names in the same scope, ignoring case, but allows them in another scope", async () => {
    await human.createView({ name: "Mine", space: "WEB", filters: { assignee: "me" } });
    const err = await errorOf(bob.createView({ name: "MINE", space: "WEB", filters: {} }));
    expect(err.code).toBe("CONFLICT");
    expect(err.hint).toContain("another name");

    await bob.createView({ name: "mine", space: "OPS", filters: {} });
    await bob.createView({ name: "Mine", filters: {} });

    const other = await human.createView({ name: "Other", space: "WEB", filters: {} });
    expect((await errorOf(human.updateView({ view: other.id, name: "mine" }))).code).toBe("CONFLICT");
    // Changing only the case of its own name is fine.
    expect((await human.updateView({ view: "WEB/mine", name: "MINE" })).name).toBe("MINE");

    // A bare name that matches several views is ambiguous; the hint offers KEY/name forms.
    const amb = await errorOf(human.queryView({ view: "mine" }));
    expect(amb.code).toBe("AMBIGUOUS");
    expect(amb.hint).toContain('"OPS/mine"');
  });

  it("validates filters with the query_tasks shape and checks spaces and lists exist", async () => {
    const bad = await errorOf(human.createView({ name: "x", filters: { limit: 5 } as never }));
    expect(bad.code).toBe("VALIDATION");
    expect(bad.hint).toContain("assignee");
    expect((await errorOf(human.createView({ name: "x", filters: { priority: ["asap"] } as never }))).code).toBe("VALIDATION");
    expect((await errorOf(human.createView({ name: "x", filters: { space: "NOPE" } }))).code).toBe("NOT_FOUND");
    expect((await errorOf(human.createView({ name: "x", space: "WEB", filters: { list: "Nope" } }))).code).toBe("NOT_FOUND");
    expect((await errorOf(human.createView({ name: "x", space: "WEB", filters: { space: "OPS" } }))).code).toBe("VALIDATION");
    expect((await errorOf(human.createView({ name: "a/b", filters: {} }))).code).toBe("VALIDATION");
    const unknown = await errorOf(human.queryView({ view: "nothing" }));
    expect(unknown.code).toBe("NOT_FOUND");
  });
});

describe("saved views: querying", () => {
  it('resolves "me" per viewer', async () => {
    await human.createView({ name: "My bugs", filters: { tags: ["bug"], assignee: "me" } });
    expect(titles(await human.queryView({ view: "My bugs" }))).toEqual(["Fix login", "Rotate keys"]);
    expect(titles(await bob.queryView({ view: "My bugs" }))).toEqual(["Fix signup"]);
    expect((await agent.queryView({ view: "My bugs" })).total).toBe(0);
  });

  it("scopes a space view to its space and lets explicit query_tasks arguments override the view", async () => {
    const v = await human.createView({ name: "Bugs", space: "WEB", filters: { tags: ["bug"] } });
    const res = await human.queryView({ view: v.id });
    expect(res.view.name).toBe("Bugs");
    expect(titles(res)).toEqual(["Fix login", "Fix signup"]);

    // query_tasks with `view`: same result, then overrides.
    expect(titles(await agent.queryTasks({ view: "WEB/Bugs" }))).toEqual(["Fix login", "Fix signup"]);
    expect(titles(await agent.queryTasks({ view: "Bugs", include_closed: true }))).toEqual(["Fix login", "Fix signup", "Old bug"]);
    expect(titles(await agent.queryTasks({ view: "Bugs", tags: ["docs"] }))).toEqual(["Write docs"]);
    expect(titles(await agent.queryTasks({ view: "Bugs", space: "OPS" }))).toEqual(["Rotate keys"]);
    expect(titles(await agent.queryTasks({ view: "Bugs", assignee: "bob" }))).toEqual(["Fix signup"]);
    expect((await agent.queryTasks({ view: "Bugs", limit: 1 })).has_more).toBe(true);

    // Stored by name, so a view keeps working when the name still resolves.
    await human.createView({ name: "Sprint", filters: { list: "WEB/Sprint 1" } });
    expect((await human.queryView({ view: "Sprint" })).total).toBe(0);
  });
});

describe("saved views: folder filter", () => {
  beforeEach(async () => {
    await human.services.folders.createFolder({ space: "WEB", name: "Releases" });
    await human.services.lists.createList({ space: "WEB", name: "v1.0", folder: "Releases" });
    await human.services.lists.createList({ space: "WEB", name: "v2.0", folder: "Releases" });
    await human.createTasks({ space: "WEB", list: "v1.0", tasks: [{ title: "Ship one", tags: ["bug"] }] });
    await human.createTasks({ space: "WEB", list: "v2.0", tasks: [{ title: "Ship two" }] });
  });

  it("saves a folder in a space view and runs it on that folder's lists only", async () => {
    const v = await human.createView({ name: "Releases", space: "WEB", filters: { folder: " releases " } });
    expect(v.filters).toEqual({ folder: "releases" });
    expect((await human.listViews({ space: "WEB" }))[0]!.filters).toEqual({ folder: "releases" });

    expect(titles(await agent.queryView({ view: "WEB/Releases" }))).toEqual(["Ship one", "Ship two"]);
    expect(titles(await agent.queryTasks({ view: v.id }))).toEqual(["Ship one", "Ship two"]);
    // Combines with the view's other filters and with explicit arguments.
    await human.updateView({ view: v.id, filters: { folder: "Releases", tags: ["bug"] } });
    expect(titles(await agent.queryTasks({ view: v.id }))).toEqual(["Ship one"]);
    expect(titles(await agent.queryTasks({ view: v.id, tags: [], list: "v2.0" }))).toEqual(["Ship two"]);
  });

  it('takes "KEY/Folder name" in an instance-wide view', async () => {
    const v = await human.createView({ name: "All releases", filters: { folder: "WEB/Releases" } });
    expect(titles(await agent.queryView({ view: v.id }))).toEqual(["Ship one", "Ship two"]);
  });

  it("rejects a folder that doesn't exist, or lives in another space", async () => {
    const missing = await errorOf(human.createView({ name: "Nope", space: "WEB", filters: { folder: "Nope" } }));
    expect(missing.code).toBe("NOT_FOUND");
    expect(missing.hint).toContain("Releases");
    await human.services.folders.createFolder({ space: "OPS", name: "Runbooks" });
    const other = await errorOf(human.createView({ name: "Wrong", space: "WEB", filters: { folder: "OPS/Runbooks" } }));
    expect(other.code).toBe("VALIDATION");
    expect(other.message).toContain("is in OPS");
    const upd = await human.createView({ name: "Plain", space: "WEB", filters: {} });
    expect((await errorOf(human.updateView({ view: upd.id, filters: { folder: "Nope" } }))).code).toBe("NOT_FOUND");
  });

  it("takes a list with a folder only when the list is in that folder", async () => {
    await human.createView({ name: "v1", space: "WEB", filters: { folder: "Releases", list: "v1.0" } });
    const outside = await errorOf(human.createView({ name: "Mixed", space: "WEB", filters: { folder: "Releases", list: "General" } }));
    expect(outside.code).toBe("VALIDATION");
    expect(outside.hint).toContain("v1.0, v2.0");
  });

  it("says when a view's KEY/folder clashes with the space it runs in", async () => {
    await human.services.folders.createFolder({ space: "OPS", name: "Runbooks" });
    await human.createView({ name: "All releases", filters: { folder: "WEB/Releases" } });
    const clash = await errorOf(agent.queryTasks({ view: "All releases", space: "OPS" }));
    expect(clash.code).toBe("VALIDATION");
    expect(clash.message).toContain("is in WEB, but the space here is OPS");
    expect(clash.hint).toContain("Runbooks");
  });

  it("keeps running a view whose folder was archived, like a list filter (decision on PR #54)", async () => {
    const v = await human.createView({ name: "Releases", space: "WEB", filters: { folder: "Releases" } });
    await human.services.folders.updateFolder({ space: "WEB", folder: "Releases", archived: true });
    expect(titles(await agent.queryView({ view: v.id }))).toEqual(["Ship one", "Ship two"]);
  });
});

describe("saved views: activity", () => {
  it("logs every change with a readable summary", async () => {
    const v = await human.createView({ name: "Bugs", space: "WEB", filters: { tags: ["bug"] } });
    await bob.updateView({ view: v.id, name: "Web bugs", filters: { tags: ["bug"], priority: ["urgent"] } });
    await bob.updateView({ view: v.id, name: "Web bugs" }); // no-op: not logged
    await agent.deleteView({ view: v.id });
    await human.queryView({ view: "nothing" }).catch(() => {}); // reads are not logged

    const { entries } = await human.getActivity({ space: "WEB" });
    const views = entries.filter((e) => e.action.startsWith("view_"));
    expect(views.map((e) => [e.action, e.actor])).toEqual([
      ["view_created", "elly"],
      ["view_updated", "bob"],
      ["view_deleted", "claude-a"],
    ]);
    expect(views[0]!.summary).toBe('elly saved view "Bugs" in WEB: tags bug');
    expect(views[1]!.summary).toContain('renamed to "Web bugs"');
    expect(views[1]!.summary).toContain("priority urgent");
    expect(views[1]!.changes?.name).toEqual(["Bugs", "Web bugs"]);
    expect(views[2]!.summary).toBe('claude-a deleted view "Web bugs" in WEB');

    await human.createView({ name: "All urgent", filters: { priority: ["urgent"] } });
    const all = (await human.getActivity({})).entries.at(-1)!;
    expect(all.summary).toBe('elly saved view "All urgent" for the whole instance: priority urgent');
    expect(all.space).toBeNull();
  });
});
