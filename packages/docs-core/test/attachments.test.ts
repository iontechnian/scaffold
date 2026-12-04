// DOCS-7: attachments (docs and assets linked to tasks, and since SCAFF-9 to lists), shown on get_task through Tasker's needs,
// on in-memory SQLite (or Postgres with SCAFFOLD_TEST_DATABASE_URL, with a temporary data dir).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Scaffold, ScaffoldError, withNeeds } from "@scaffold/platform-core";
import { TaskerSubjectActivity, taskerModule } from "@scaffold/tasker-core";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { AttachmentDetail, AttachmentSummary, docsModule } from "../src/index.js";
import { freshDatabase, testDialect } from "../../tasker-core/test/db.js";

let dataDir: string | null = null;
beforeAll(() => {
  if (testDialect === "postgres") vi.stubEnv("SCAFFOLD_DATA_DIR", (dataDir = mkdtempSync(join(tmpdir(), "scaffold-attachments-"))));
});
afterAll(() => {
  vi.unstubAllEnvs();
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
});

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

// A module with no migrations or services that hands the tests the database handle, so they can
// remove rows no API removes (a target that no longer exists) or fill a table quickly.
let rawDb: any;
const probe = { name: "probe", migrations: {}, createServices: (root: { db: unknown }) => ((rawDb = root.db), {}) };

/** The server's composition (scaffold-server/src/modules.ts); `bare` loads both modules without needs. */
function composed(bare: boolean) {
  if (bare) return [taskerModule, docsModule, probe] as const;
  return [
    withNeeds(taskerModule, { detailEnrichers: [new AttachmentDetail()], summaryEnrichers: [new AttachmentSummary()] }),
    withNeeds(docsModule, { subjectActivity: new TaskerSubjectActivity() }),
    probe,
  ] as const;
}

async function open({ bare = false } = {}) {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const svc = await Scaffold.open({ modules: composed(bare), databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
  cleanups.push(() => svc.close());
  const s = svc.services;
  await s.spaces.createSpace({ name: "Website", key: "WEB" });
  await s.taskWrites.createTasks({ tasks: [{ title: "Login page" }, { title: "Signup page" }] });
  await s.collections.createCollection({ key: "arch", name: "Architecture" });
  const page = await s.docs.createDoc({ collection: "arch", title: "Overview", content: "# Overview\n" });
  const asset = await s.assets.createFromText({ text: "ok 1\n", filename: "run.log", title: "Test run" });
  return { svc, s, page, asset };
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

describe("attachments", () => {
  it("attaches a page and a file to a task and shows them on get_task, with a count on summaries", async () => {
    const { s, page, asset } = await open();
    const first = await s.attachments.attach({ subject: "WEB-1", target: page.uri, note: " the design " });
    expect(first).toMatchObject({
      id: expect.stringMatching(/^att_/),
      subject: "task://WEB-1",
      uri: "doc://arch/overview",
      kind: "markdown",
      title: "Overview",
      media_type: null,
      content_url: null,
      note: "the design",
      position: 1024,
      created_by: "elly",
    });
    const second = await s.attachments.attach({ subject: "task://web-1", target: asset.uri });
    expect(second).toMatchObject({ uri: asset.uri, kind: "asset", title: "Test run", media_type: "text/plain", content_url: asset.content_url, note: null, position: 2048 });

    const task = await s.tasks.getTask("WEB-1");
    expect(task.attachments!.map((a) => a.uri)).toEqual(["doc://arch/overview", asset.uri]);
    expect(task.attachments![0]).not.toHaveProperty("subject");
    expect((await s.tasks.getTask("WEB-2")).attachments).toEqual([]);
    const { tasks } = await s.tasks.queryTasks({});
    expect(tasks.find((t) => t.ref === "WEB-1")?.attachment_count).toBe(2);
    expect(tasks.find((t) => t.ref === "WEB-2")).not.toHaveProperty("attachment_count");
    expect(await s.attachments.listAttachments({ subject: "WEB-1" })).toEqual([first, second]);
  });

  it("stores both ends by stable id, so a slug change shows the new link", async () => {
    const { s, page } = await open();
    await s.attachments.attach({ subject: "WEB-1", target: "arch/overview" });
    const task = await s.tasks.getTask("WEB-1");
    // The task's stable link reads the same attachments, shown with its readable link.
    expect(await s.attachments.listAttachments({ subject: `task://${task.id}` })).toMatchObject([{ subject: "task://WEB-1", uri: "doc://arch/overview" }]);
    await s.docs.updateDoc({ doc: page.uri, slug: "big-picture" });
    expect((await s.tasks.getTask("WEB-1")).attachments![0]).toMatchObject({ uri: "doc://arch/big-picture" });
    // The stable and bare forms name the same doc.
    await rejects(s.attachments.attach({ subject: `task://${task.id}`, target: page.id }), "CONFLICT");
  });

  it("shows a file doc with its file's media type", async () => {
    const { s, asset } = await open();
    const fileDoc = await s.docs.createDoc({ collection: "arch", title: "Run log", asset: asset.uri });
    expect(await s.attachments.attach({ subject: "WEB-1", target: fileDoc.uri })).toMatchObject({ kind: "file", title: "Run log", media_type: "text/plain", content_url: asset.content_url });
  });

  it("refuses unknown subjects and targets with hints", async () => {
    const { s, page } = await open();
    await rejects(s.attachments.attach({ subject: "WEB-99", target: page.uri }), "NOT_FOUND");
    await rejects(s.attachments.attach({ subject: "space://WEB", target: page.uri }), "VALIDATION");
    await rejects(s.attachments.attach({ subject: "WEB-1", target: "doc://arch/missing" }), "NOT_FOUND");
    await rejects(s.attachments.attach({ subject: "WEB-1", target: "asset://ast_0000000000000000" }), "NOT_FOUND");
    await rejects(s.attachments.attach({ subject: "WEB-1", target: "doc://arch/" }), "VALIDATION");
    await rejects(s.attachments.attach({ subject: "WEB-1", target: "doc://arch/overview#overview" }), "VALIDATION");
    await rejects(s.attachments.attach({ subject: "WEB-1", target: "https://example.com" }), "VALIDATION");
    await rejects(s.attachments.attach({ subject: "WEB-1", target: "overview" }), "VALIDATION");
    await s.attachments.attach({ subject: "WEB-1", target: page.uri });
    await rejects(s.attachments.attach({ subject: "WEB-1", target: page.uri }), "CONFLICT");
  });

  it("logs attach and detach under the target, in the task's history", async () => {
    const { s, page, asset } = await open();
    await s.attachments.attach({ subject: "WEB-1", target: page.uri });
    await s.attachments.attach({ subject: "WEB-1", target: asset.uri });
    const detached = await s.attachments.detach({ subject: "WEB-1", target: asset.uri });
    expect(detached.detached).toMatchObject({ uri: asset.uri, subject: "task://WEB-1" });
    expect((await s.assets.getAsset(asset.id)).id).toBe(asset.id); // the file stays

    const recent = (await s.tasks.getTask("WEB-1")).recent_activity;
    expect(recent.filter((e) => e.action === "attached" || e.action === "detached").map((e) => [e.action, e.subject, e.task_ref])).toEqual(
      expect.arrayContaining([
        ["attached", `doc://arch/${page.id}`, "WEB-1"],
        ["attached", asset.uri, "WEB-1"],
        ["detached", asset.uri, "WEB-1"],
      ]),
    );
    const onDoc = (await s.activity.getActivity({ subject: "doc://arch/" })).entries.find((e) => e.action === "attached")!;
    expect(onDoc.summary).toBe('elly attached doc://arch/overview ("Overview") to WEB-1');
    expect((await s.activity.getActivity({ subject: asset.uri })).entries.map((e) => e.action)).toEqual(["asset_created", "attached", "detached"]);
    expect((await s.activity.getActivity({ task: "WEB-1" })).entries.map((e) => e.action)).toContain("detached");

    await rejects(s.attachments.detach({ subject: "WEB-1", target: asset.uri }), "NOT_FOUND");
    await rejects(s.attachments.detach({ subject: "WEB-2", target: page.uri }), "NOT_FOUND");
  });

  it("detaches a target that no longer exists by any id form of its link", async () => {
    const { s, page, asset } = await open();
    await s.attachments.attach({ subject: "WEB-1", target: page.uri });
    await s.attachments.attach({ subject: "WEB-1", target: asset.uri });
    await s.attachments.attach({ subject: "WEB-2", target: page.uri });
    await rawDb.deleteFrom("assets").where("id", "=", asset.id).execute();
    await rawDb.deleteFrom("docs").where("id", "=", page.id).execute();
    expect((await s.tasks.getTask("WEB-1")).attachments).toMatchObject([
      { uri: `doc://arch/${page.id}`, kind: "doc", title: null, missing: true },
      { uri: asset.uri, kind: "asset", title: null, missing: true },
    ]);
    await rejects(s.attachments.detach({ subject: "WEB-1", target: "ast_0000000000000000" }), "NOT_FOUND");
    expect((await s.attachments.detach({ subject: "WEB-1", target: asset.id })).detached).toMatchObject({ uri: asset.uri, missing: true });
    expect((await s.attachments.detach({ subject: "WEB-1", target: page.id })).detached).toMatchObject({ uri: `doc://arch/${page.id}` });
    expect((await s.attachments.detach({ subject: "WEB-2", target: `doc://${page.id}` })).detached).toMatchObject({ uri: `doc://arch/${page.id}` });
    expect((await s.activity.getActivity({ subject: asset.uri })).entries.map((e) => e.action)).toEqual(["asset_created", "attached", "detached"]);
  });

  it("caps a task's attachments at the most reorder can list", async () => {
    const { s, page } = await open();
    const task = await s.tasks.getTask("WEB-1");
    const rows = Array.from({ length: 500 }, (_, i) => ({
      id: `att_fill${i}`,
      subject: `task://${task.id}`,
      target: `asset://ast_fill${i}`,
      note: null,
      position: (i + 1) * 1024,
      created_by: "elly",
      created_at: "2026-12-02T00:00:00.000Z",
    }));
    for (let i = 0; i < rows.length; i += 100) await rawDb.insertInto("attachments").values(rows.slice(i, i + 100)).execute();
    const err = await rejects(s.attachments.attach({ subject: "WEB-1", target: page.uri }), "VALIDATION");
    expect(err.message).toContain("500");
    await s.attachments.attach({ subject: "WEB-2", target: page.uri });
  });

  it("reorders a subject's attachments when given each of them once", async () => {
    const { s, page, asset } = await open();
    const a = await s.attachments.attach({ subject: "WEB-1", target: page.uri });
    const b = await s.attachments.attach({ subject: "WEB-1", target: asset.uri });
    await rejects(s.attachments.reorderAttachments({ subject: "WEB-1", order: [b.id] }), "VALIDATION");
    await rejects(s.attachments.reorderAttachments({ subject: "WEB-1", order: [b.id, b.id] }), "VALIDATION");
    await rejects(s.attachments.reorderAttachments({ subject: "WEB-1", order: [b.id, "att_nope"] }), "VALIDATION");
    const reordered = await s.attachments.reorderAttachments({ subject: "WEB-1", order: [b.id, a.id] });
    expect(reordered.map((x) => [x.id, x.position])).toEqual([
      [b.id, 1024],
      [a.id, 2048],
    ]);
    expect((await s.tasks.getTask("WEB-1")).attachments!.map((x) => x.id)).toEqual([b.id, a.id]);
    const entry = (await s.activity.getActivity({ subject: "task://WEB-1" })).entries.find((e) => e.action === "attachments_reordered")!;
    expect(entry).toMatchObject({ task_ref: "WEB-1", changes: { order: [[page.uri, asset.uri], [asset.uri, page.uri]] } });
    // The same order again changes and logs nothing.
    await s.attachments.reorderAttachments({ subject: "WEB-1", order: [b.id, a.id] });
    expect((await s.activity.getActivity({ subject: "task://WEB-1" })).entries.filter((e) => e.action === "attachments_reordered")).toHaveLength(1);
  });

  it("works with the modules loaded bare: no attachments on get_task, entries under the target only", async () => {
    const { s, page } = await open({ bare: true });
    await s.attachments.attach({ subject: "WEB-1", target: page.uri });
    const task = await s.tasks.getTask("WEB-1");
    expect(task).not.toHaveProperty("attachments");
    expect(task.recent_activity.map((e) => e.action)).not.toContain("attached");
    expect((await s.activity.getActivity({ subject: page.uri })).entries.map((e) => e.action)).toContain("attached");
    expect(await s.attachments.listAttachments({ subject: "WEB-1" })).toHaveLength(1);
  });

  describe("on a list (SCAFF-9, decisions.md D60)", () => {
    async function withMilestone() {
      const o = await open();
      const beta = await o.s.lists.createList({ space: "WEB", name: "Beta", milestone: true });
      return { ...o, beta };
    }

    it("attaches, lists, reorders and detaches by the list's link, stored by its id", async () => {
      const { s, page, asset, beta } = await withMilestone();
      const first = await s.attachments.attach({ subject: "list://WEB/Beta", target: page.uri, note: "the plan" });
      expect(first).toMatchObject({ subject: "list://WEB/Beta", uri: "doc://arch/overview", note: "the plan", position: 1024 });
      const second = await s.attachments.attach({ subject: `list://${beta.id}`, target: asset.uri });
      expect((await rawDb.selectFrom("attachments").select("subject").execute()).map((r: any) => r.subject)).toEqual([`list://${beta.id}`, `list://${beta.id}`]);

      await s.lists.updateList({ list: beta.id, name: "Beta launch" });
      const listed = await s.attachments.listAttachments({ subject: "list://web/beta launch" });
      expect(listed.map((a) => [a.subject, a.uri])).toEqual([
        ["list://WEB/Beta launch", "doc://arch/overview"],
        ["list://WEB/Beta launch", asset.uri],
      ]);
      expect((await s.attachments.reorderAttachments({ subject: `list://${beta.id}`, order: [second.id, first.id] })).map((a) => a.id)).toEqual([second.id, first.id]);
      await rejects(s.attachments.attach({ subject: `list://${beta.id}`, target: page.uri }), "CONFLICT");

      expect((await s.attachments.detach({ subject: "list://WEB/Beta launch", target: page.uri })).detached).toMatchObject({ uri: "doc://arch/overview" });
      expect((await s.attachments.listAttachments({ subject: `list://${beta.id}` })).map((a) => a.uri)).toEqual([asset.uri]);
      // A task's attachments are its own: the list's don't show on its tasks.
      expect(await s.attachments.listAttachments({ subject: "WEB-1" })).toEqual([]);
    });

    it("logs attach and detach under the target, in the list's space", async () => {
      const { s, page } = await withMilestone();
      await s.attachments.attach({ subject: "list://WEB/Beta", target: page.uri });
      await s.attachments.detach({ subject: "list://WEB/Beta", target: page.uri });
      const inSpace = (await s.activity.getActivity({ space: "WEB" })).entries.filter((e) => e.action === "attached" || e.action === "detached");
      expect(inSpace.map((e) => [e.action, e.subject, e.task_ref ?? null, e.summary])).toEqual([
        ["attached", `doc://arch/${page.id}`, null, 'elly attached doc://arch/overview ("Overview") to list WEB/Beta'],
        ["detached", `doc://arch/${page.id}`, null, 'elly detached doc://arch/overview ("Overview") from list WEB/Beta'],
      ]);
    });

    it("refuses a missing list and other schemes with hints", async () => {
      const { s, page } = await withMilestone();
      const missing = await rejects(s.attachments.attach({ subject: "list://WEB/Gamma", target: page.uri }), "NOT_FOUND");
      expect(missing.hint).toMatch(/list:\/\/KEY/);
      await rejects(s.attachments.attach({ subject: "list://lst_missing", target: page.uri }), "NOT_FOUND");
      const other = await rejects(s.attachments.attach({ subject: "space://WEB", target: page.uri }), "VALIDATION");
      expect(other.hint).toMatch(/list:\/\//);
      await rejects(s.attachments.detach({ subject: "list://WEB/Beta", target: page.uri }), "NOT_FOUND");
    });
  });
});
