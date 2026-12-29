// DOCS-13: deleting an archived doc for good, with its subtree (admin only), on Postgres (a fresh
// schema per test, with a temporary data dir).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Scaffold, ScaffoldError, withNeeds } from "@scaffold/platform-core";
import { TaskerSubjectActivity, taskerModule } from "@scaffold/tasker-core";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { AttachmentDetail, AttachmentSummary, docsModule } from "../src/index.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

let dataDir: string | null = null;
beforeAll(() => {
  vi.stubEnv("SCAFFOLD_DATA_DIR", (dataDir = mkdtempSync(join(tmpdir(), "scaffold-doc-delete-"))));
});
afterAll(() => {
  vi.unstubAllEnvs();
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
});

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

// A module with no migrations or services that hands the tests the database handle, for a write in
// another transaction racing the delete.
let rawDb: any;
const probe = { name: "probe", migrations: {}, createServices: (root: { db: unknown }) => ((rawDb = root.db), {}) };

async function open() {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const modules = [
    withNeeds(taskerModule, { detailEnrichers: [new AttachmentDetail()], summaryEnrichers: [new AttachmentSummary()] }),
    withNeeds(docsModule, { subjectActivity: new TaskerSubjectActivity() }),
    probe,
  ] as const;
  const svc = await Scaffold.open({ modules, databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
  cleanups.push(() => svc.close());
  await svc.services.collections.createCollection({ key: "arch", name: "Architecture" });
  return svc;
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

describe("deleting a doc", () => {
  it("refuses a doc that isn't archived, pointing at update_doc", async () => {
    const svc = await open();
    const page = await svc.services.docs.createDoc({ collection: "arch", title: "Overview" });
    const err = await rejects(svc.services.docs.delete({ doc: page.uri }), "VALIDATION");
    expect(err.hint).toContain("update_doc");
    expect((await svc.services.docs.getDoc(page.id)).slug).toBe("overview");
  });

  it("removes the doc and its whole subtree, archived or not, and frees the slugs", async () => {
    const svc = await open();
    const d = svc.services.docs;
    const root = await d.createDoc({ collection: "arch", title: "Old" });
    const child = await d.createDoc({ collection: "arch", title: "Child", parent: "old" });
    const grandchild = await d.createDoc({ collection: "arch", title: "Grandchild", parent: "child" });
    await d.createDoc({ collection: "arch", title: "Kept" });
    await d.updateDoc({ doc: root.uri, archived: true });
    const result = await d.delete({ doc: "arch/old", expected_version: 2 });
    expect(result).toEqual({
      deleted: { id: root.id, uri: "doc://arch/old", stable_uri: root.stable_uri, kind: "markdown", title: "Old" },
      descendants: [
        { id: child.id, uri: "doc://arch/child", stable_uri: child.stable_uri, kind: "markdown", title: "Child" },
        { id: grandchild.id, uri: "doc://arch/grandchild", stable_uri: grandchild.stable_uri, kind: "markdown", title: "Grandchild" },
      ],
    });
    const tree = await d.listTree({ collection: "arch", include_archived: true });
    expect(tree.docs.map((n) => n.slug)).toEqual(["kept"]);
    await rejects(d.getDoc(child.id), "NOT_FOUND");
    expect((await d.createDoc({ collection: "arch", title: "Old" })).slug).toBe("old");
    expect((await d.createDoc({ collection: "arch", title: "Again", slug: "child" })).slug).toBe("child");
  });

  it("waits for a child being created under the subtree, and deletes it too, instead of failing on the foreign key", async () => {
    const svc = await open();
    const d = svc.services.docs;
    const root = await d.createDoc({ collection: "arch", title: "Old" });
    const child = await d.createDoc({ collection: "arch", title: "Child", parent: "old" });
    await d.updateDoc({ doc: root.uri, archived: true });
    // Another transaction inserts a grandchild under the live child and holds off committing.
    let inserted!: () => void;
    let commit!: () => void;
    const insertedP = new Promise<void>((r) => (inserted = r));
    const commitP = new Promise<void>((r) => (commit = r));
    const ts = new Date().toISOString();
    const { collection_id } = await rawDb.selectFrom("docs").select("collection_id").where("id", "=", child.id).executeTakeFirstOrThrow();
    const racing = rawDb.transaction().execute(async (trx: any) => {
      await trx
        .insertInto("docs")
        .values({ id: "doc_racing00000000", collection_id, parent_id: child.id, position: 1024, slug: "late", kind: "markdown", title: "Late", content: "", asset_id: null, version: 1, created_by: "elly", updated_by: "elly", created_at: ts, updated_at: ts, archived_at: null })
        .execute();
      inserted();
      await commitP;
    });
    await insertedP;
    const deleting = d.delete({ doc: root.id });
    await new Promise((r) => setTimeout(r, 300)); // the delete is now waiting on the collection, which the insert's foreign-key check holds
    commit();
    await racing;
    const result = await deleting;
    expect(result.descendants.map((x) => x.uri)).toEqual(["doc://arch/child", "doc://arch/late"]);
    expect((await d.listTree({ collection: "arch", include_archived: true })).docs).toEqual([]);
  });

  // A delete in progress, played by another transaction that locks the collection as delete does
  // and removes the subtree, then holds off committing: a create or move under a doc of that subtree
  // waits, then gets NOT_FOUND, not a raw foreign-key error from a parent it read before the delete.
  async function deleteInProgress(collectionId: string, ids: string[]) {
    let locked!: () => void;
    let commit!: () => void;
    const lockedP = new Promise<void>((r) => (locked = r));
    const commitP = new Promise<void>((r) => (commit = r));
    const done = rawDb.transaction().execute(async (trx: any) => {
      await trx.selectFrom("collections").select("id").where("id", "=", collectionId).forUpdate().execute();
      await trx.deleteFrom("docs").where("id", "in", ids).execute();
      locked();
      await commitP;
    });
    await lockedP;
    return async () => {
      commit();
      await done;
    };
  }

  for (const how of ["create", "move"] as const) {
    it(`a ${how} under the subtree while it is being deleted waits, then gets NOT_FOUND`, async () => {
      const svc = await open();
      const d = svc.services.docs;
      const root = await d.createDoc({ collection: "arch", title: "Old" });
      const child = await d.createDoc({ collection: "arch", title: "Child", parent: "old" });
      const other = await d.createDoc({ collection: "arch", title: "Other" });
      const { collection_id } = await rawDb.selectFrom("docs").select("collection_id").where("id", "=", child.id).executeTakeFirstOrThrow();
      const finish = await deleteInProgress(collection_id, [root.id, child.id]);
      const racing = how === "create" ? d.createDoc({ collection: "arch", title: "Late", parent: "child" }) : d.updateDoc({ doc: other.uri, parent: "child" });
      const settled = racing.then(
        () => null,
        (e) => e,
      );
      await new Promise((r) => setTimeout(r, 300)); // waiting on the collection's lock
      await finish();
      const err = await settled;
      expect(err).toBeInstanceOf(ScaffoldError);
      expect(err.code).toBe("NOT_FOUND");
      expect((await d.listTree({ collection: "arch", include_archived: true })).docs.map((n) => n.slug)).toEqual(["other"]);
    });
  }

  it("checks expected_version", async () => {
    const svc = await open();
    const page = await svc.services.docs.createDoc({ collection: "arch", title: "Overview" });
    await svc.services.docs.updateDoc({ doc: page.uri, archived: true });
    await rejects(svc.services.docs.delete({ doc: page.uri, expected_version: 1 }), "CONFLICT");
    expect((await svc.services.docs.getDoc(page.id)).archived).toBe(true);
  });

  it("is admin only: a member gets FORBIDDEN and nothing changes", async () => {
    const svc = await open();
    const page = await svc.services.docs.createDoc({ collection: "arch", title: "Overview" });
    await svc.services.docs.updateDoc({ doc: page.uri, archived: true });
    const { token } = await svc.services.tokens.createToken({ actor: "bob", kind: "human", role: "member" });
    const bob = (await svc.authenticate(token))!;
    const err = await rejects(bob.services.docs.delete({ doc: page.uri }), "FORBIDDEN");
    expect(err.message).toContain("Deleting a doc");
    expect((await svc.services.docs.getDoc(page.id)).id).toBe(page.id);
  });

  it("logs doc_deleted under each deleted doc's stable link, naming the subtree", async () => {
    const svc = await open();
    const d = svc.services.docs;
    const root = await d.createDoc({ collection: "arch", title: "Old notes" });
    const child = await d.createDoc({ collection: "arch", title: "Child", parent: "old-notes" });
    await d.updateDoc({ doc: root.uri, archived: true });
    await d.delete({ doc: root.id });
    const own = await svc.services.activity.getActivity({ subject: root.stable_uri });
    expect(own.entries.at(-1)).toMatchObject({ action: "doc_deleted", summary: "elly deleted doc arch/old-notes (Old notes) and its 1 descendant" });
    const kid = await svc.services.activity.getActivity({ subject: child.stable_uri });
    expect(kid.entries.at(-1)).toMatchObject({ action: "doc_deleted", summary: "elly deleted doc arch/child (Child) with arch/old-notes" });
  });

  it("keeps a file doc's asset, and attachments and embeds of a deleted doc read as missing", async () => {
    const svc = await open();
    const s = svc.services;
    await s.spaces.createSpace({ name: "Website", key: "WEB" });
    await s.taskWrites.createTasks({ tasks: [{ title: "Login page" }] });
    const asset = await s.assets.createFromText({ text: "ok 1\n", filename: "run.log", title: "Test run" });
    const file = await s.docs.createDoc({ collection: "arch", title: "Run log", asset: asset.uri });
    const flow = await s.docs.createDoc({ collection: "arch", title: "Flow" });
    const page = await s.docs.createDoc({ collection: "arch", title: "Overview", content: "![The flow](doc://arch/flow)\n" });
    await s.attachments.attach({ subject: "WEB-1", target: flow.uri });
    for (const doc of [file, flow]) {
      await s.docs.updateDoc({ doc: doc.id, archived: true });
      await s.docs.delete({ doc: doc.id });
    }
    expect((await s.assets.getAsset(asset.uri)).id).toBe(asset.id);
    expect((await s.tasks.getTask("WEB-1")).attachments).toMatchObject([{ uri: flow.stable_uri, kind: "doc", missing: true }]);
    expect((await s.docs.getDoc(page.uri)).embeds).toEqual([{ uri: "doc://arch/flow", kind: null, title: null, missing: true }]);
    expect((await s.links.describe([flow.stable_uri, flow.uri])).get(flow.stable_uri)).toMatchObject({ exists: false, kind: null });
  });
});
