// DOCS-1: collections, on in-memory SQLite (or Postgres with SCAFFOLD_TEST_DATABASE_URL).
import { Scaffold, ScaffoldError, type ActorInput } from "@scaffold/platform-core";
import { taskerModule } from "@scaffold/tasker-core";
import { afterEach, describe, expect, it } from "vitest";
import { docsModule } from "../src/index.js";
// The shared test-database helper (in-memory SQLite, or a fresh Postgres schema).
import { freshDatabase } from "../../tasker-core/test/db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function open(actor: ActorInput = { id: "elly", kind: "human" }) {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  // Tasker creates the platform's tables, so it is always loaded (decisions.md D23).
  const svc = await Scaffold.open({ modules: [taskerModule, docsModule] as const, databaseUrl: db.url, actor });
  cleanups.push(() => svc.close());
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

describe("collections", () => {
  it("creates a collection with a lowercase key and lists it", async () => {
    const svc = await open();
    const created = await svc.services.collections.createCollection({ key: "Arch", name: " Architecture ", description: "How the system fits together." });
    expect(created).toMatchObject({
      key: "arch",
      name: "Architecture",
      description: "How the system fits together.",
      uri: "doc://arch/",
      space: null,
      created_by: "elly",
    });
    expect(created.id).toMatch(/^col_/);
    expect(created).not.toHaveProperty("archived");
    await svc.services.collections.createCollection({ key: "adr", name: "Decisions" });
    expect((await svc.services.collections.listCollections()).map((c) => c.key)).toEqual(["adr", "arch"]);
    expect(await svc.services.collections.getCollection("ARCH")).toEqual(created);
    expect(await svc.services.collections.getCollection(created.id)).toEqual(created);
  });

  it("refuses a used key, a bad key and an unknown collection, with hints", async () => {
    const svc = await open();
    await svc.services.collections.createCollection({ key: "arch", name: "Architecture" });
    const dup = await rejects(svc.services.collections.createCollection({ key: "ARCH", name: "Again" }), "CONFLICT");
    expect(dup.message).toContain('"arch"');
    await rejects(svc.services.collections.createCollection({ key: "a", name: "Short" }), "VALIDATION");
    await rejects(svc.services.collections.createCollection({ key: "1abc", name: "Digit" }), "VALIDATION");
    await rejects(svc.services.collections.createCollection({ key: "a".repeat(21), name: "Long" }), "VALIDATION");
    await rejects(svc.services.collections.createCollection({ key: "ok", name: "  " }), "VALIDATION");
    const missing = await rejects(svc.services.collections.getCollection("nope"), "NOT_FOUND");
    expect(missing.hint).toContain("arch");
  });

  it("logs every mutation under the collection's doc:// prefix", async () => {
    const svc = await open();
    await svc.services.collections.createCollection({ key: "arch", name: "Architecture" });
    await svc.services.collections.updateCollection({ collection: "arch", name: "System architecture", description: "Diagrams and overviews." });
    await svc.services.collections.updateCollection({ collection: "arch", archived: true });
    await svc.services.collections.updateCollection({ collection: "arch", archived: false });
    await svc.services.collections.updateCollection({ collection: "arch", name: "System architecture" }); // no change, no entry
    await svc.services.collections.updateCollection({ collection: "arch", description: "Overviews.", archived: true }); // an update that also archives
    await svc.services.collections.updateCollection({ collection: "arch", archived: false });
    const { entries } = await svc.services.activity.getActivity({ subject: "doc://arch/" });
    expect(entries.map((e) => [e.action, e.subject])).toEqual([
      ["collection_created", "doc://arch/"],
      ["collection_updated", "doc://arch/"],
      ["collection_archived", "doc://arch/"],
      ["collection_unarchived", "doc://arch/"],
      ["collection_updated", "doc://arch/"],
      ["collection_unarchived", "doc://arch/"],
    ]);
    expect(entries[4]!.summary).toMatch(/updated collection arch: .*archived/);
    expect(entries[4]!.changes).toMatchObject({ archived: [false, true] });
    expect(entries[0]!.summary).toContain("created collection arch (Architecture)");
    expect(entries[1]!.changes).toMatchObject({ name: ["Architecture", "System architecture"] });
    expect((await svc.services.activity.getActivity({ subject: "doc://" })).entries).toHaveLength(6);
  });

  it("hides archived collections unless asked, and keeps the key", async () => {
    const svc = await open();
    await svc.services.collections.createCollection({ key: "old", name: "Old" });
    const archived = await svc.services.collections.updateCollection({ collection: "old", archived: true });
    expect(archived.archived).toBe(true);
    expect(await svc.services.collections.listCollections()).toEqual([]);
    expect((await svc.services.collections.listCollections({ include_archived: true })).map((c) => c.key)).toEqual(["old"]);
    await rejects(svc.services.collections.createCollection({ key: "old", name: "New" }), "CONFLICT");
  });

  it("links a collection to a Tasker space through space:// links (Q6), stored by id", async () => {
    const svc = await open();
    const space = await svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
    await svc.services.spaces.createSpace({ name: "Mobile", key: "MOB" });
    const col = await svc.services.collections.createCollection({ key: "web", name: "Website docs", space: "web" });
    expect(col.space).toBe("space://WEB");
    const viaUri = await svc.services.collections.createCollection({ key: "web2", name: "More", space: `space://${space.id}` });
    expect(viaUri.space).toBe("space://WEB");

    const moved = await svc.services.collections.updateCollection({ collection: "web", space: "space://MOB" });
    expect(moved.space).toBe("space://MOB");
    const { entries } = await svc.services.activity.getActivity({ subject: "doc://web/" });
    expect(entries.at(-1)!.changes).toMatchObject({ space: ["space://WEB", "space://MOB"] });
    expect((await svc.services.collections.updateCollection({ collection: "web", space: null })).space).toBeNull();
    expect((await svc.services.collections.updateCollection({ collection: "web", space: "SPACE://WEB" })).space).toBe("space://WEB");
    await svc.services.collections.updateCollection({ collection: "web", space: null });

    await rejects(svc.services.collections.createCollection({ key: "x1", name: "X", space: "NOPE" }), "NOT_FOUND");
    await rejects(svc.services.collections.createCollection({ key: "x2", name: "X", space: "task://WEB-1" }), "VALIDATION");
    await rejects(svc.services.collections.createCollection({ key: "x3", name: "X", space: "space://bad key" }), "VALIDATION");
    expect((await svc.services.collections.listCollections()).map((c) => c.key)).toEqual(["web", "web2"]);
    await rejects(svc.services.collections.createCollection({ key: "x4", name: "X", space: "TASK://WEB-1" }), "VALIDATION");
  });

  it("opens next to Tasker without colliding, and Tasker alone still opens the database afterwards", async () => {
    const db = await freshDatabase();
    cleanups.push(db.drop);
    const both = await Scaffold.open({ modules: [taskerModule, docsModule] as const, databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
    cleanups.push(() => both.close());
    if (db.url === "sqlite::memory:") return; // a second connection to :memory: is another database
    const taskerOnly = await Scaffold.open({ modules: [taskerModule] as const, databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
    cleanups.push(() => taskerOnly.close());
    expect(Object.keys(taskerOnly.services)).not.toContain("collections");
  });
});
