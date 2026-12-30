// DOCS-19: tasks blocks (docs/suite/docs.md §10): the `tasks` kind's parsing and checks on save,
// Tasker's `TaskerTaskList` behind `DocsNeeds.taskList` (filters, views, ids, missing refs, run as
// the reader), get_doc's blocks and outline, and the web's resolve (`svc.services.blocks`).
import { Scaffold, ScaffoldError, withNeeds } from "@scaffold/platform-core";
import { taskerModule, TaskerTaskList } from "@scaffold/tasker-core";
import { afterEach, describe, expect, it } from "vitest";
import { type BlockDTO, blockKinds, docsModule, findBlocks, type OutlineEntry } from "../src/index.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

const withPort = () => [taskerModule, withNeeds(docsModule, { taskList: new TaskerTaskList() })] as const;
const bare = () => [taskerModule, docsModule] as const;

async function open({ port = true } = {}) {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const svc = await Scaffold.open({ modules: (port ? withPort() : bare()) as ReturnType<typeof withPort>, databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
  cleanups.push(() => svc.close());
  const s = svc.services;
  await s.spaces.createSpace({ name: "Website", key: "WEB" });
  await s.taskWrites.createTasks({
    tasks: [
      { title: "Login page", priority: "high", assignees: ["elly"], tags: ["ui"] },
      { title: "Signup page", assignees: ["bob"], tags: ["ui"] },
      { title: "API docs", priority: "low" },
    ],
  });
  await s.collections.createCollection({ key: "arch", name: "Architecture" });
  return { svc, s };
}

async function rejects(p: Promise<unknown>, code: string) {
  const err = await p.then(
    () => null,
    (e) => e,
  );
  expect(err).toBeInstanceOf(ScaffoldError);
  expect(err.code).toBe(code);
  expect(err.hint).toBeTruthy();
  return err as ScaffoldError;
}

const tasks = (body: string) => ["```tasks", body, "```"].join("\n");
const page = (...blocks: string[]) => ["# Plan", "", ...blocks.flatMap((b) => [b, ""])].join("\n");
const blocksOf = (doc: Record<string, unknown>) => doc.blocks as BlockDTO[];

describe("parsing tasks blocks", () => {
  const registry = blockKinds([]);
  const one = (body: string) => findBlocks(tasks(body), registry)[0]!;

  it("reads a filter or ids, with title and id kept apart from the filter", () => {
    const f = one("space: WEB\nstatus: [todo, in_progress]\ntitle: Editor work\nid: editor-work");
    expect(f).toMatchObject({ kind: "tasks", id: "editor-work", fields: { title: "Editor work", filter: { space: "WEB", status: ["todo", "in_progress"] } } });
    expect(f.error).toBeUndefined();
    const ids = one("ids: [web-1, WEB-3]");
    expect(ids).toMatchObject({ id: null, fields: { ids: ["WEB-1", "WEB-3"] } });
  });

  it.each([
    ["", "empty"],
    ["- a\n- b", "isn't a mapping"],
    ["space: WEB\n---\nspace: DOCS", "more than one YAML document"],
    ["base: &b WEB\nspace: *b", "an anchor"],
    ["space: *b", "alias"],
    ["space: !!str WEB", "tag"],
    ["space: [WEB", "doesn't parse"],
    ["ids: [WEB-1]\nspace: WEB", "mixes `ids` with filter keys (space)"],
    ["ids: [nope]", "isn't a list of task refs"],
    ["id: Not A Slug\nspace: WEB", "isn't a slug"],
    ["title: [a]", "`title` isn't text"],
  ])("keeps a parse error on the block: %j", (body, message) => {
    const b = one(body);
    expect(b.error?.code).toBe("VALIDATION");
    expect(b.error?.message).toContain(message);
    expect(b.error?.hint).toBeTruthy();
  });
});

describe("tasks blocks on save", () => {
  it("refuses an unknown key, a bad value and a bad body, naming the block and the valid keys", async () => {
    const { s } = await open();
    let err = await rejects(s.docs.createDoc({ collection: "arch", title: "P", content: page(tasks("space: WEB\nowner: elly")) }), "VALIDATION");
    expect(err.message).toBe('The tasks block at line 3 (section #plan): Unknown key "owner".');
    expect(err.hint).toContain("Valid keys: space, list, folder, status");
    expect(err.hint).not.toContain("offset");
    err = await rejects(s.docs.createDoc({ collection: "arch", title: "P", content: page(tasks("status: todo")) }), "VALIDATION");
    expect(err.message).toContain("`status`");
    expect(err.hint).toContain("Status names and/or categories");
    await rejects(s.docs.createDoc({ collection: "arch", title: "P", content: page(tasks("limit: 500")) }), "VALIDATION");
    await rejects(s.docs.createDoc({ collection: "arch", title: "P", content: page(tasks("offset: 5")) }), "VALIDATION");
    await rejects(s.docs.createDoc({ collection: "arch", title: "P", content: page(tasks("ids: [WEB-1]\ntags: [ui]")) }), "VALIDATION");
  });

  it("doesn't resolve names on save: an unknown space saves and reads as the block's error", async () => {
    const { s } = await open();
    const doc = await s.docs.createDoc({ collection: "arch", title: "P", content: page(tasks("space: NOPE\nid: lost")) });
    const read = await s.docs.getDoc(doc.id);
    const [b] = blocksOf(read);
    expect(b).toMatchObject({ id: "lost", kind: "tasks", section: "plan", filter: { space: "NOPE" }, error: { code: "NOT_FOUND" } });
    expect(b!.error!.hint).toBeTruthy();
    // Editing elsewhere on the page keeps working with the stored bad block.
    await s.docs.updateDoc({ doc: doc.id, append: "More." });
  });

  it("without Tasker's port keeps blocks as text: not checked, read as unavailable", async () => {
    const { s } = await open({ port: false });
    const doc = await s.docs.createDoc({ collection: "arch", title: "P", content: page(tasks("space: WEB\nowner: elly")) });
    const read = await s.docs.getDoc(doc.id);
    expect(blocksOf(read)[0]).toMatchObject({ kind: "tasks", filter: { space: "WEB", owner: "elly" }, unavailable: "Tasker isn't loaded" });
    expect((read.outline as OutlineEntry[])[0]!.blocks![0]!.summary).toBe("tasks: space WEB, owner elly: Tasker isn't loaded");
  });
});

describe("get_doc with tasks blocks", () => {
  it("lists a filter's total and first tasks compact, with the outline line", async () => {
    const { s } = await open();
    const doc = await s.docs.createDoc({ collection: "arch", title: "P", content: page(tasks("space: WEB\ntags: [ui]\ntitle: UI work\nid: ui")) });
    const read = await s.docs.getDoc(doc.id);
    expect(blocksOf(read)).toEqual([
      {
        id: "ui",
        kind: "tasks",
        section: "plan",
        line: 3,
        title: "UI work",
        filter: { space: "WEB", tags: ["ui"] },
        total: 2,
        tasks: [
          { ref: "WEB-1", title: "Login page", status: "To Do", status_category: "todo", assignees: ["elly"], priority: "high" },
          { ref: "WEB-2", title: "Signup page", status: "To Do", status_category: "todo", assignees: ["bob"], priority: null },
        ],
      },
    ]);
    expect((read.outline as OutlineEntry[])[0]!.blocks).toEqual([{ id: "ui", kind: "tasks", summary: 'tasks "UI work": space WEB, tags ui: 2 tasks' }]);
    // A #block= link reads the section holding it.
    expect((await s.docs.getDoc(`${doc.uri}#block=ui`)).section).toMatchObject({ slug: "plan" });
  });

  it("shows at most 20 tasks with more and a hint, whatever the block's limit", async () => {
    const { s } = await open();
    await s.taskWrites.createTasks({ tasks: Array.from({ length: 22 }, (_, i) => ({ title: `Chore ${i + 1}`, tags: ["chore"] })) });
    const doc = await s.docs.createDoc({ collection: "arch", title: "P", content: page(tasks("tags: [chore]\nlimit: 100"), tasks("tags: [chore]\nlimit: 3")) });
    const [big, small] = blocksOf(await s.docs.getDoc(doc.id));
    expect(big).toMatchObject({ total: 22, more: true });
    expect(big!.tasks).toHaveLength(20);
    expect(big!.hint).toContain("query_tasks");
    expect(small).toMatchObject({ total: 22, more: true });
    expect(small!.tasks).toHaveLength(3);
  });

  it("lists ids in order, reporting refs that no longer exist as missing", async () => {
    const { s } = await open();
    const doc = await s.docs.createDoc({ collection: "arch", title: "P", content: page(tasks("ids: [WEB-3, WEB-99, WEB-1]")) });
    const [b] = blocksOf(await s.docs.getDoc(doc.id));
    expect(b).toMatchObject({ ids: ["WEB-3", "WEB-99", "WEB-1"], total: 2, missing: ["WEB-99"] });
    expect((b!.tasks as { ref: string }[]).map((t) => t.ref)).toEqual(["WEB-3", "WEB-1"]);
    expect(b!.more).toBeUndefined();
  });

  it("keeps an archived task an ids block names, flagged archived, while a filter leaves it out", async () => {
    const { s } = await open();
    await s.taskWrites.updateTask({ task: "WEB-1", archived: true });
    const doc = await s.docs.createDoc({ collection: "arch", title: "P", content: page(tasks("ids: [WEB-1, WEB-2]"), tasks("space: WEB\ntags: [ui]")) });
    const [ids, filter] = blocksOf(await s.docs.getDoc(doc.id));
    expect(ids!.tasks).toEqual([expect.objectContaining({ ref: "WEB-1", archived: true }), expect.not.objectContaining({ archived: expect.anything() })]);
    expect((ids!.tasks as { ref: string }[])[1]!.ref).toBe("WEB-2");
    expect(filter).toMatchObject({ total: 1, tasks: [{ ref: "WEB-2" }] });
  });

  it("starts from a saved view and gives an unknown status, list or view as the block's error", async () => {
    const { s } = await open();
    await s.views.createView({ name: "UI", space: "WEB", filters: { tags: ["ui"] } });
    const doc = await s.docs.createDoc({
      collection: "arch",
      title: "P",
      content: page(tasks("view: WEB/UI\nassignee: bob"), tasks("space: WEB\nstatus: [Shipping]"), tasks("space: WEB\nlist: Nope"), tasks("view: Nope")),
    });
    const [view, status, list, missingView] = blocksOf(await s.docs.getDoc(doc.id));
    expect(view).toMatchObject({ total: 1, tasks: [{ ref: "WEB-2" }] });
    expect(status!.error).toMatchObject({ code: "VALIDATION", message: 'Unknown status "Shipping" in WEB.' });
    expect(status!.error!.hint).toContain('"In Review"');
    expect(list!.error?.code).toBe("NOT_FOUND");
    expect(missingView!.error?.code).toBe("NOT_FOUND");
  });

  it("with blocks: false shows only what is written", async () => {
    const { s } = await open();
    const doc = await s.docs.createDoc({ collection: "arch", title: "P", content: page(tasks("space: WEB")) });
    const read = await s.docs.getDoc(doc.id, undefined, { blocks: false });
    expect(blocksOf(read)).toEqual([{ id: null, kind: "tasks", section: "plan", line: 3, filter: { space: "WEB" } }]);
    expect((read.outline as OutlineEntry[])[0]!.blocks![0]!.summary).toBe("tasks: space WEB");
  });

  it("runs as the reader: `me` is whoever reads the page, a member included", async () => {
    const { svc, s } = await open();
    const doc = await s.docs.createDoc({ collection: "arch", title: "P", content: page(tasks("assignee: me")) });
    const { token } = await s.tokens.createToken({ actor: "bob", kind: "human", role: "member" });
    const bob = (await svc.authenticate(token))!;
    const mine = (r: Record<string, unknown>) => (blocksOf(r)[0]!.tasks as { ref: string }[]).map((t) => t.ref);
    expect(mine(await s.docs.getDoc(doc.id))).toEqual(["WEB-1"]);
    expect(mine(await bob.services.docs.getDoc(doc.id))).toEqual(["WEB-2"]);
    // A member writes tasks blocks too, checked the same way.
    await rejects(bob.services.docs.updateDoc({ doc: doc.id, append: tasks("owner: bob") }), "VALIDATION");
  });
});

describe("resolving block text (the web's resolve)", () => {
  it("resolves sources in order with each block's own limit, and a page's stored blocks", async () => {
    const { s } = await open();
    await s.taskWrites.createTasks({ tasks: Array.from({ length: 22 }, (_, i) => ({ title: `Chore ${i + 1}`, tags: ["chore"] })) });
    const res = await s.blocks.resolve({
      blocks: [
        { kind: "tasks", source: tasks("tags: [chore]\nlimit: 25") },
        { kind: "tasks", source: "no block here" },
        { kind: "sketch", source: tasks("space: WEB") },
        { kind: "tasks", source: tasks("ids: [WEB-2]") },
      ],
    });
    expect(res.blocks).toHaveLength(4);
    expect(res.blocks[0]).toMatchObject({ kind: "tasks", total: 22 });
    expect(res.blocks[0]!.tasks).toHaveLength(22);
    expect(res.blocks[1]).toMatchObject({ kind: "tasks", error: { code: "VALIDATION", message: "The source isn't a tasks block." } });
    expect(res.blocks[2]!.error?.message).toBe('Block kind "sketch" isn\'t loaded.');
    expect(res.blocks[3]).toMatchObject({ total: 1, tasks: [{ ref: "WEB-2" }] });

    const doc = await s.docs.createDoc({ collection: "arch", title: "P", content: page(tasks("space: WEB\nid: all")) });
    const stored = await s.blocks.resolve({ page: doc.uri });
    expect(stored).toMatchObject({ page: doc.uri, blocks: [{ id: "all", section: "plan", line: 3, total: 25 }] });
    await rejects(s.blocks.resolve({}), "VALIDATION");
  });
});
