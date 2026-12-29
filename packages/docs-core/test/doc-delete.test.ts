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

async function open() {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const modules = [
    withNeeds(taskerModule, { detailEnrichers: [new AttachmentDetail()], summaryEnrichers: [new AttachmentSummary()] }),
    withNeeds(docsModule, { subjectActivity: new TaskerSubjectActivity() }),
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
