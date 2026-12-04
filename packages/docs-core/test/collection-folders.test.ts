// SCAFF-5: collections in a Tasker folder of their space, through folder:// links (decisions.md D59).
// In-memory SQLite, or Postgres with SCAFFOLD_TEST_DATABASE_URL.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Scaffold, ScaffoldError } from "@scaffold/platform-core";
import { taskerModule } from "@scaffold/tasker-core";
import { afterEach, describe, expect, it } from "vitest";
import { docsModule } from "../src/index.js";
import { freshDatabase, testDialect } from "../../tasker-core/test/db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function open() {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const svc = await Scaffold.open({ modules: [taskerModule, docsModule] as const, databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
  cleanups.push(() => svc.close());
  await svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
  await svc.services.spaces.createSpace({ name: "Mobile", key: "MOB" });
  await svc.services.folders.createFolder({ space: "WEB", name: "Design" });
  await svc.services.folders.createFolder({ space: "WEB", name: "Ops" });
  await svc.services.folders.createFolder({ space: "MOB", name: "Releases" });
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

describe("collections in folders", () => {
  it("puts a collection in a folder of its space by name, link or id, stores it stable and shows it readable", async () => {
    const svc = await open();
    const c = svc.services.collections;
    const created = await c.createCollection({ key: "web", name: "Website docs", space: "WEB", folder: "design" });
    expect(created).toMatchObject({ space: "space://WEB", folder: "folder://WEB/Design" });
    const stored = await svc.db.selectFrom("collections" as any).select("folder" as any).where("key" as any, "=", "web").executeTakeFirstOrThrow();
    expect((stored as { folder: string }).folder).toMatch(/^folder:\/\/fol_/);

    expect((await c.updateCollection({ collection: "web", folder: "folder://web/ops" })).folder).toBe("folder://WEB/Ops");
    const opsId = (await svc.services.links.normalize(["folder://WEB/Ops"], "stable")).get("folder://WEB/Ops")!.slice("folder://".length);
    expect((await c.updateCollection({ collection: "web", folder: opsId })).folder).toBe("folder://WEB/Ops");
    expect((await c.updateCollection({ collection: "web", folder: null })).folder).toBeNull();
    // A collection without a folder, and one without a space, show null.
    expect((await c.createCollection({ key: "loose", name: "Loose" })).folder).toBeNull();
    expect((await c.getCollection("web")).folder).toBeNull();
  });

  it("refuses a folder that is missing, archived, in another space, not a folder, or on a collection without a space", async () => {
    const svc = await open();
    const c = svc.services.collections;
    await c.createCollection({ key: "web", name: "Website docs", space: "WEB" });
    await c.createCollection({ key: "loose", name: "Loose" });

    const missing = await rejects(c.updateCollection({ collection: "web", folder: "Nope" }), "NOT_FOUND");
    expect(missing.message).toContain("in WEB");
    expect(missing.hint).toContain("create_folder");
    const other = await rejects(c.updateCollection({ collection: "web", folder: "folder://MOB/Releases" }), "VALIDATION");
    expect(other.message).toContain("folder://MOB/Releases");
    expect(other.hint).toContain("WEB");
    await rejects(c.updateCollection({ collection: "web", folder: "task://WEB-1" }), "VALIDATION");
    await rejects(c.updateCollection({ collection: "web", folder: "folder://bad" }), "VALIDATION");
    const spaceless = await rejects(c.updateCollection({ collection: "loose", folder: "Design" }), "VALIDATION");
    expect(spaceless.hint).toContain("space");
    await rejects(c.createCollection({ key: "x1", name: "X", folder: "Design" }), "VALIDATION");
    await rejects(c.createCollection({ key: "x2", name: "X", space: "MOB", folder: "Design" }), "NOT_FOUND");

    await svc.services.folders.updateFolder({ space: "WEB", folder: "Design", archived: true });
    const archived = await rejects(c.updateCollection({ collection: "web", folder: "Design" }), "VALIDATION");
    expect(archived.hint).toContain("update_folder");
    expect((await c.getCollection("web")).folder).toBeNull();
    expect((await c.listCollections()).map((x) => x.key)).toEqual(["loose", "web"]); // nothing was created
  });

  it("takes a folder as \"KEY/Name\" of the collection's own space, and an id for a name with \"#\"", async () => {
    const svc = await open();
    const c = svc.services.collections;
    await c.createCollection({ key: "web", name: "Website docs", space: "WEB" });
    expect((await c.updateCollection({ collection: "web", folder: "WEB/Ops" })).folder).toBe("folder://WEB/Ops");
    expect((await c.updateCollection({ collection: "web", folder: "web / Design" })).folder).toBe("folder://WEB/Design");
    // Another space's prefix stays part of the name, so it isn't found in WEB.
    await rejects(c.updateCollection({ collection: "web", folder: "MOB/Releases" }), "NOT_FOUND");

    const hash = await svc.services.folders.createFolder({ space: "WEB", name: "Release #2" });
    for (const ref of ["Release #2", "WEB/Release #2", "folder://WEB/Release #2"]) {
      const err = await rejects(c.updateCollection({ collection: "web", folder: ref }), "VALIDATION");
      expect(err.hint, ref).toContain("fol_");
    }
    // By id it works, and the DTO shows the stable link, since the name can't sit in one.
    expect((await c.updateCollection({ collection: "web", folder: hash.id })).folder).toBe(`folder://${hash.id}`);
  });

  it("says when a collection's space no longer exists, with a hint to set it again", async () => {
    const svc = await open();
    const c = svc.services.collections;
    await c.createCollection({ key: "web", name: "Website docs", space: "WEB" });
    // Spaces aren't deleted through the API; a collection can still outlive its space's row.
    await svc.db.updateTable("collections" as any).set({ space: "space://spc_gone" } as any).where("key" as any, "=", "web").execute();
    const err = await rejects(c.updateCollection({ collection: "web", folder: "Design" }), "NOT_FOUND");
    expect(err.message).toContain("no longer exists");
    expect(err.hint).toContain("`space`");
    expect((await c.updateCollection({ collection: "web", space: "WEB", folder: "Design" })).folder).toBe("folder://WEB/Design");
  });

  it("shows a collection whose folder is archived at the space's root, and back in the folder when it is restored", async () => {
    const svc = await open();
    const c = svc.services.collections;
    await c.createCollection({ key: "web", name: "Website docs", space: "WEB", folder: "Design" });
    await svc.services.folders.updateFolder({ space: "WEB", folder: "Design", archived: true });
    expect((await c.getCollection("web")).folder).toBeNull();
    expect((await c.listCollections({ space: "WEB" }))[0]!.folder).toBeNull();
    await svc.services.folders.updateFolder({ space: "WEB", folder: "Design", archived: false });
    expect((await c.getCollection("web")).folder).toBe("folder://WEB/Design");
    // A renamed folder shows its new name.
    await svc.services.folders.updateFolder({ space: "WEB", folder: "Design", name: "UX" });
    expect((await c.getCollection("web")).folder).toBe("folder://WEB/UX");
  });

  it("takes a collection out of its folder when its space changes, unless the update names a folder of the new space", async () => {
    const svc = await open();
    const c = svc.services.collections;
    await c.createCollection({ key: "web", name: "Website docs", space: "WEB", folder: "Design" });
    expect((await c.updateCollection({ collection: "web", space: "WEB" })).folder).toBe("folder://WEB/Design"); // same space: kept
    expect(await c.updateCollection({ collection: "web", space: "MOB" })).toMatchObject({ space: "space://MOB", folder: null });
    expect(await c.updateCollection({ collection: "web", space: "WEB", folder: "Ops" })).toMatchObject({ space: "space://WEB", folder: "folder://WEB/Ops" });
    // Moving and naming a folder of the old space is refused, and nothing changes.
    await rejects(c.updateCollection({ collection: "web", space: "MOB", folder: "Ops" }), "NOT_FOUND");
    await rejects(c.updateCollection({ collection: "web", space: "MOB", folder: "folder://WEB/Ops" }), "VALIDATION");
    expect(await c.getCollection("web")).toMatchObject({ space: "space://WEB", folder: "folder://WEB/Ops" });
    expect(await c.updateCollection({ collection: "web", space: null })).toMatchObject({ space: null, folder: null });
    const stored = await svc.db.selectFrom("collections" as any).select("folder" as any).where("key" as any, "=", "web").executeTakeFirstOrThrow();
    expect((stored as { folder: string | null }).folder).toBeNull();
  });

  it("logs putting in, moving and taking out with readable summaries", async () => {
    const svc = await open();
    const c = svc.services.collections;
    await c.createCollection({ key: "web", name: "Website docs", space: "WEB", folder: "Design" });
    await c.updateCollection({ collection: "web", folder: "Ops" });
    await c.updateCollection({ collection: "web", folder: "Ops" }); // no change, no entry
    await c.updateCollection({ collection: "web", folder: null });
    await c.updateCollection({ collection: "web", folder: "Design", name: "Site docs" });
    await c.updateCollection({ collection: "web", space: "MOB" });
    const { entries } = await svc.services.activity.getActivity({ subject: "doc://web/" });
    expect(entries.map((e) => e.summary)).toEqual([
      "elly created collection web (Website docs) in folder folder://WEB/Design",
      "elly moved collection web from folder folder://WEB/Design to folder folder://WEB/Ops",
      "elly took collection web out of folder folder://WEB/Ops, to its space's root",
      "elly updated collection web: name Website docs → Site docs; folder none → folder://WEB/Design",
      "elly updated collection web: space space://WEB → space://MOB; folder folder://WEB/Design → none",
    ]);
    expect(entries[1]!.changes).toEqual({ folder: ["folder://WEB/Design", "folder://WEB/Ops"] });
    expect(entries.map((e) => e.action)).toEqual(["collection_created", "collection_updated", "collection_updated", "collection_updated", "collection_updated"]);
  });

  it("lists one space's collections", async () => {
    const svc = await open();
    const c = svc.services.collections;
    await c.createCollection({ key: "web", name: "Website docs", space: "WEB", folder: "Design" });
    await c.createCollection({ key: "web2", name: "More", space: "space://WEB" });
    await c.createCollection({ key: "mob", name: "Mobile docs", space: "MOB" });
    await c.createCollection({ key: "loose", name: "Loose" });
    expect((await c.listCollections({ space: "WEB" })).map((x) => [x.key, x.folder])).toEqual([
      ["web", "folder://WEB/Design"],
      ["web2", null],
    ]);
    expect((await c.listCollections({ space: "mob" })).map((x) => x.key)).toEqual(["mob"]);
    await rejects(c.listCollections({ space: "NOPE" }), "NOT_FOUND");
  });
});

describe("docs/0006_collection_folders", () => {
  it("adds an empty folder to the collections a database already has", async () => {
    // A second connection to :memory: is another database, so SQLite uses a file here.
    let url: string;
    if (testDialect === "sqlite") {
      const dir = mkdtempSync(join(tmpdir(), "scaff5-"));
      cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
      url = `sqlite:${join(dir, "x.db")}`;
    } else {
      const db = await freshDatabase();
      cleanups.push(db.drop);
      url = db.url;
    }
    const { "docs/0006_collection_folders": _added, ...before } = docsModule.migrations;
    const old = await Scaffold.open({ modules: [taskerModule, { ...docsModule, migrations: before }] as const, databaseUrl: url, actor: { id: "elly", kind: "human" } });
    await old.db
      .insertInto("collections" as any)
      .values({ id: "col_old", key: "old", name: "Old", description: null, space: null, created_by: "elly", created_at: "2026-12-01T00:00:00.000Z", updated_at: "2026-12-01T00:00:00.000Z", archived_at: null } as any)
      .execute();
    await old.close();

    const svc = await Scaffold.open({ modules: [taskerModule, docsModule] as const, databaseUrl: url, actor: { id: "elly", kind: "human" } });
    cleanups.push(() => svc.close());
    expect(await svc.services.collections.getCollection("old")).toMatchObject({ key: "old", space: null, folder: null });
    await svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
    await svc.services.folders.createFolder({ space: "WEB", name: "Design" });
    expect((await svc.services.collections.updateCollection({ collection: "old", space: "WEB", folder: "Design" })).folder).toBe("folder://WEB/Design");
  });
});
