// DOCS-2: docs in a collection's tree, the kind registry and doc:// links, on in-memory SQLite (or
// Postgres with SCAFFOLD_TEST_DATABASE_URL).
import { Scaffold, ScaffoldError, withNeeds, type ActorInput } from "@scaffold/platform-core";
import { sql } from "kysely";
import { taskerModule } from "@scaffold/tasker-core";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { docsModule, updateDocShape, createDocShape, type DocKind, type DocNode } from "../src/index.js";
import { freshDatabase, testDialect } from "../../tasker-core/test/db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function open(module: typeof docsModule | ReturnType<typeof withNeeds> = docsModule, actor: ActorInput = { id: "elly", kind: "human" }) {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const svc = await Scaffold.open({ modules: [taskerModule, module as typeof docsModule] as const, databaseUrl: db.url, actor });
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

const shape = (nodes: DocNode[]): unknown[] => nodes.map((n) => (n.children.length ? [n.slug, shape(n.children)] : n.slug));

describe("docs", () => {
  it("creates markdown pages with slugs from their titles, unique per collection", async () => {
    const svc = await open();
    const page = await svc.services.docs.createDoc({ collection: "arch", title: " Système: overview & API! ", content: "# Hello" });
    expect(page).toMatchObject({
      collection: "arch",
      slug: "systeme-overview-api",
      uri: "doc://arch/systeme-overview-api",
      stable_uri: `doc://arch/${page.id}`,
      kind: "markdown",
      viewer: "markdown",
      title: "Système: overview & API!",
      parent: null,
      position: 1024,
      version: 1,
      content: "# Hello",
      created_by: "elly",
      updated_by: "elly",
    });
    expect(page.id).toMatch(/^doc_/);
    const again = await svc.services.docs.createDoc({ collection: "ARCH", title: "Systeme overview, API" });
    expect([again.slug, again.content, again.position]).toEqual(["systeme-overview-api-2", "", 2048]);
    expect((await svc.services.docs.createDoc({ collection: "arch", title: "!!!" })).slug).toBe("page");
    expect((await svc.services.docs.createDoc({ collection: "arch", title: "x".repeat(70) })).slug).toHaveLength(60);
    const explicit = await svc.services.docs.createDoc({ collection: "arch", title: "Whatever", slug: "Custom-Slug" });
    expect(explicit.slug).toBe("custom-slug");
    await rejects(svc.services.docs.createDoc({ collection: "arch", title: "Dup", slug: "custom-slug" }), "CONFLICT");
    await rejects(svc.services.docs.createDoc({ collection: "arch", title: "Bad", slug: "not_ok" }), "VALIDATION");
    await rejects(svc.services.docs.createDoc({ collection: "arch", title: "  " }), "VALIDATION");
    await rejects(svc.services.docs.createDoc({ collection: "nope", title: "X" }), "NOT_FOUND");
  });

  it("reads a doc by link, path, stable link or id, reads a #fragment as a section, and refuses collections", async () => {
    const svc = await open();
    const page = await svc.services.docs.createDoc({ collection: "arch", title: "Overview" });
    for (const ref of ["doc://arch/overview", "DOC://ARCH/Overview", "arch/overview", page.id, `doc://${page.id}`, page.stable_uri]) {
      expect((await svc.services.docs.getDoc(ref)).id).toBe(page.id);
    }
    // DOCS-5: a #fragment reads that section, so a heading the page lacks is NOT_FOUND.
    await rejects(svc.services.docs.getDoc("doc://arch/overview#intro"), "NOT_FOUND");
    await rejects(svc.services.docs.getDoc("doc://arch/"), "VALIDATION");
    await rejects(svc.services.docs.getDoc("overview"), "VALIDATION");
    const missing = await rejects(svc.services.docs.getDoc("doc://arch/missing"), "NOT_FOUND");
    expect(missing.hint).toContain('"arch"');
    await svc.services.collections.createCollection({ key: "other", name: "Other" });
    await rejects(svc.services.docs.getDoc(`doc://other/${page.id}`), "NOT_FOUND");
  });

  it("nests, moves and reorders pages, refusing cycles and other collections", async () => {
    const svc = await open();
    const d = svc.services.docs;
    await d.createDoc({ collection: "arch", title: "A" });
    await d.createDoc({ collection: "arch", title: "B" });
    await d.createDoc({ collection: "arch", title: "A1", parent: "a" });
    await d.createDoc({ collection: "arch", title: "A1x", parent: "doc://arch/a1" });
    await d.createDoc({ collection: "arch", title: "A2", parent: "a", position: 10 });
    let tree = await d.listTree({ collection: "arch" });
    expect(tree.collection).toMatchObject({ key: "arch", uri: "doc://arch/" });
    expect(shape(tree.docs)).toEqual([["a", ["a2", ["a1", ["a1x"]]]], "b"]);
    expect(tree.docs[0]!.child_count).toBe(2);
    expect(tree.docs[0]).not.toHaveProperty("content");

    // Move B under A1x (goes last), then A1 to the top level, then reorder.
    const moved = await d.updateDoc({ doc: "arch/b", parent: "a1x" });
    expect([moved.parent, moved.version]).toEqual(["doc://arch/a1x", 2]);
    await rejects(d.updateDoc({ doc: "arch/a", parent: "b" }), "VALIDATION"); // b is inside a
    await rejects(d.updateDoc({ doc: "arch/a", parent: "a" }), "VALIDATION");
    await d.updateDoc({ doc: "arch/a1", parent: null });
    await d.updateDoc({ doc: "arch/a1", position: 1 });
    tree = await d.listTree({ collection: "arch" });
    expect(shape(tree.docs)).toEqual([["a1", [["a1x", ["b"]]]], ["a", ["a2"]]]);

    await svc.services.collections.createCollection({ key: "other", name: "Other" });
    const elsewhere = await d.createDoc({ collection: "other", title: "Elsewhere" });
    await rejects(d.updateDoc({ doc: "arch/a", parent: elsewhere.uri }), "VALIDATION");
    await rejects(d.createDoc({ collection: "arch", title: "X", parent: elsewhere.uri }), "VALIDATION");
  });

  it("archives a doc with its subtree hidden from the tree, and keeps its link", async () => {
    const svc = await open();
    const d = svc.services.docs;
    await d.createDoc({ collection: "arch", title: "A" });
    await d.createDoc({ collection: "arch", title: "A1", parent: "a" });
    const archived = await d.updateDoc({ doc: "arch/a", archived: true });
    expect(archived.archived).toBe(true);
    expect((await d.listTree({ collection: "arch" })).docs).toEqual([]);
    const all = await d.listTree({ collection: "arch", include_archived: true });
    expect(shape(all.docs)).toEqual([["a", ["a1"]]]);
    expect(all.docs[0]!.archived).toBe(true);
    expect((await d.getDoc("doc://arch/a")).archived).toBe(true);
    await rejects(d.createDoc({ collection: "arch", title: "Under", parent: "a" }), "VALIDATION");
    await rejects(d.createDoc({ collection: "arch", title: "Again", slug: "a" }), "CONFLICT");
  });

  it("edits content by replace or append, with optimistic locking and no-op updates", async () => {
    const svc = await open();
    const d = svc.services.docs;
    const page = await d.createDoc({ collection: "arch", title: "Notes", content: "first\n" });
    const appended = await d.updateDoc({ doc: page.uri, append: "second", expected_version: 1 });
    expect([appended.content, appended.version]).toEqual(["first\n\nsecond", 2]);
    await rejects(d.updateDoc({ doc: page.uri, content: "lost", expected_version: 1 }), "CONFLICT");
    const replaced = await d.updateDoc({ doc: page.uri, content: "new text", title: "Notes v2", expected_version: 2 });
    expect([replaced.content, replaced.title, replaced.slug, replaced.version]).toEqual(["new text", "Notes v2", "notes", 3]);
    expect((await d.updateDoc({ doc: page.uri, content: "new text", title: "Notes v2" })).version).toBe(3);
    await rejects(d.updateDoc({ doc: page.uri, content: "a", append: "b" }), "VALIDATION");
    expect((await d.updateDoc({ doc: (await d.createDoc({ collection: "arch", title: "Empty" })).uri, append: "only" })).content).toBe("only");
    await rejects(d.updateDoc({ doc: page.uri, content: "x".repeat(1_000_001) }), "VALIDATION");
  });

  it("changes a slug explicitly; the old one stops resolving and the stable link keeps working", async () => {
    const svc = await open();
    const d = svc.services.docs;
    const page = await d.createDoc({ collection: "arch", title: "Overview" });
    await d.createDoc({ collection: "arch", title: "Taken" });
    await rejects(d.updateDoc({ doc: page.uri, slug: "taken" }), "CONFLICT");
    const renamed = await d.updateDoc({ doc: page.uri, slug: "system-overview" });
    expect(renamed.uri).toBe("doc://arch/system-overview");
    await rejects(d.getDoc("doc://arch/overview"), "NOT_FOUND");
    expect((await d.getDoc(page.stable_uri)).slug).toBe("system-overview");
    expect((await svc.services.links.normalize([page.stable_uri], "readable")).get(page.stable_uri)).toBe("doc://arch/system-overview");
  });

  it("logs every mutation under the doc's stable link, inside its collection's prefix, without the text", async () => {
    const svc = await open();
    const d = svc.services.docs;
    const page = await d.createDoc({ collection: "arch", title: "Overview", content: "secret words" });
    await d.updateDoc({ doc: page.uri, content: "more secret words here" });
    await d.updateDoc({ doc: page.uri, archived: true });
    await d.updateDoc({ doc: page.uri, archived: false, title: "Overview 2" });
    const own = await svc.services.activity.getActivity({ subject: "doc://arch/overview" });
    expect(own.entries.map((e) => [e.action, e.subject])).toEqual([
      ["doc_created", page.stable_uri],
      ["doc_updated", page.stable_uri],
      ["doc_archived", page.stable_uri],
      ["doc_updated", page.stable_uri],
    ]);
    expect(own.entries[1]!.changes).toEqual({ content_length: [12, 22] });
    expect(own.entries[1]!.summary).toBe("elly updated doc arch/overview: content_length 12 → 22");
    expect(JSON.stringify(own.entries)).not.toContain("secret");
    const all = await svc.services.activity.getActivity({ subject: "doc://arch/" });
    expect(all.entries.map((e) => e.action)).toEqual(["collection_created", "doc_created", "doc_updated", "doc_archived", "doc_updated"]);
    expect(all.entries[0]!.subject).toBe("doc://arch/");
    // A prefix built from a doc's readable link would never match: refused with the exact form.
    await rejects(svc.services.activity.getActivity({ subject: "doc://arch/overview/" }), "VALIDATION");
  });

  it("resolves doc:// links through the registry: collections, docs and fragments", async () => {
    const svc = await open();
    const page = await svc.services.docs.createDoc({ collection: "arch", title: "Overview", content: "Intro.\n\n## Data flow\n\nText." });
    const uris = ["doc://arch/", "doc://arch/overview", "doc://arch/overview#data-flow", "doc://arch/overview#Data-Flow", "doc://arch/overview#nope", `doc://${page.id}`, `doc://arch/${page.id}`, "doc://arch/missing", "doc://nope/"];
    const described = await svc.services.links.describe(uris);
    expect(described.get("doc://arch/")).toMatchObject({ exists: true, kind: "collection", title: "Architecture", stable: "doc://arch/", readable: "doc://arch/" });
    expect(described.get("doc://arch/overview")).toMatchObject({ exists: true, kind: "doc", title: "Overview", stable: page.stable_uri, readable: page.uri });
    expect(described.get("doc://arch/overview#data-flow")).toMatchObject({ stable: `${page.stable_uri}#data-flow`, readable: `${page.uri}#data-flow` });
    // DOCS-5: a fragment on a markdown page is checked against its outline, and shown lowercase.
    expect(described.get("doc://arch/overview#Data-Flow")).toMatchObject({ exists: true, readable: `${page.uri}#data-flow` });
    expect(described.get("doc://arch/overview#nope")!.exists).toBe(false);
    expect(described.get(`doc://${page.id}`)).toMatchObject({ exists: true, readable: page.uri, stable: page.stable_uri });
    expect(described.get(`doc://arch/${page.id}`)).toMatchObject({ exists: true, readable: page.uri });
    expect(described.get("doc://arch/missing")!.exists).toBe(false);
    expect(described.get("doc://nope/")!.exists).toBe(false);
    for (const bad of ["doc://arch", "doc://arch/a/b", "doc://arch/#x", "doc://arch/a_b", "doc://arch/ok#", "doc://1x/ok"]) {
      expect(() => svc.services.links.parse(bad)).toThrow(ScaffoldError);
    }
    const err = (() => {
      try {
        svc.services.links.parse("doc://arch");
      } catch (e) {
        return e as ScaffoldError;
      }
    })();
    expect(err!.hint).toContain('"doc://arch/"');
  });

  it("registers markdown and file, refuses unknown kinds, file docs without an asset and markdown with one, and takes kinds through needs", async () => {
    const svc = await open();
    expect((await rejects(svc.services.docs.createDoc({ collection: "arch", title: "F", kind: "file" }), "VALIDATION")).message).toContain("needs `asset`");
    // The asset's row is enough for this rule; its bytes (and a data dir on Postgres) aren't needed.
    await svc.db
      .insertInto("assets")
      .values({ id: "ast_rule1", sha256: null, size_bytes: null, media_type: "text/plain", filename: "a.txt", title: null, width: null, height: null, duration_ms: null, status: "pending", created_by: "elly", created_at: new Date().toISOString() })
      .execute();
    expect((await rejects(svc.services.docs.createDoc({ collection: "arch", title: "M", kind: "markdown", asset: "asset://ast_rule1" }), "VALIDATION")).message).toContain("doesn't wrap an asset");
    const unknown = await rejects(svc.services.docs.createDoc({ collection: "arch", title: "D", kind: "diagram" }), "VALIDATION");
    expect(unknown.hint).toContain("markdown, file");

    const diagramKind: DocKind = {
      name: "diagram",
      viewer: "diagram",
      description: "A diagram.",
      appendable: false,
      creatable: true,
      content(content) {
        JSON.parse(content ?? "{}");
        return content ?? "{}";
      },
      read: (row) => ({ model: JSON.parse(row.content ?? "{}") }),
    };
    const withDiagrams = await open(withNeeds(docsModule, { kinds: [diagramKind] }));
    const diagram = await withDiagrams.services.docs.createDoc({ collection: "arch", title: "Map", kind: "Diagram", content: '{"nodes":[]}' });
    expect(diagram).toMatchObject({ kind: "diagram", viewer: "diagram", model: { nodes: [] } });
    await rejects(withDiagrams.services.docs.updateDoc({ doc: diagram.uri, append: "x" }), "VALIDATION");

    const twice = await open(withNeeds(docsModule, { kinds: [{ ...diagramKind, name: "markdown" }] })).catch((e) => e);
    expect(twice).toBeInstanceOf(ScaffoldError);
    expect(twice.code).toBe("CONFLICT");
    const upper = await open(withNeeds(docsModule, { kinds: [{ ...diagramKind, name: "Diagram" }] })).catch((e) => e);
    expect(upper).toBeInstanceOf(ScaffoldError);
    expect(upper.code).toBe("VALIDATION");
  });

  it("never loses a concurrent edit: the update is guarded by the version it read", async () => {
    const svc = await open();
    const d = svc.services.docs;
    const page = await d.createDoc({ collection: "arch", title: "Log", content: "start" });
    // SQLite serializes the two transactions, so both succeed; on Postgres both read version 1, and
    // the second's guarded UPDATE matches no row once the first commits, so it is a CONFLICT.
    const results = await Promise.allSettled([d.updateDoc({ doc: page.uri, append: "one" }), d.updateDoc({ doc: page.uri, append: "two" })]);
    const after = await d.getDoc(page.uri);
    const ok = results.filter((r) => r.status === "fulfilled").length;
    for (const r of results) if (r.status === "rejected") expect((r.reason as ScaffoldError).code).toBe("CONFLICT");
    expect(after.version).toBe(1 + ok);
    expect(["one", "two"].filter((w) => (after.content as string).includes(w))).toHaveLength(ok);
  });

  it("bounds positions to the integer column's range", () => {
    expect(z.object(updateDocShape).safeParse({ doc: "arch/a", position: 2 ** 31 }).success).toBe(false);
    expect(z.object(createDocShape).safeParse({ collection: "arch", title: "A", position: -(2 ** 31) - 1 }).success).toBe(false);
    expect(z.object(updateDocShape).safeParse({ doc: "arch/a", position: 2 ** 31 - 1 }).success).toBe(true);
  });

  it("reads and updates a doc within a collection given by key or id, and not across collections", async () => {
    const svc = await open();
    const d = svc.services.docs;
    const col = await svc.services.collections.getCollection("arch");
    const page = await d.createDoc({ collection: "arch", title: "Overview" });
    expect((await d.getDoc("overview", col.id)).id).toBe(page.id);
    expect((await d.updateDoc({ doc: "overview", title: "New" }, col.id)).title).toBe("New");
    await svc.services.collections.createCollection({ key: "other", name: "Other" });
    await rejects(d.getDoc("overview", "other"), "NOT_FOUND");
    await rejects(d.getDoc(page.id, "other"), "NOT_FOUND");
  });

  // Deterministic on Postgres: another transaction holds the row while the edit reads version 1,
  // then bumps the version and commits; the edit's guarded UPDATE then matches nothing.
  it.skipIf(testDialect !== "postgres")("refuses an edit whose row changed between its read and its write (Postgres)", async () => {
    const svc = await open();
    const page = await svc.services.docs.createDoc({ collection: "arch", title: "Raced", content: "start" });
    let edit!: Promise<unknown>;
    await svc.db.transaction().execute(async (trx) => {
      await sql`select id from docs where id = ${page.id} for update`.execute(trx);
      edit = svc.services.docs.updateDoc({ doc: page.uri, append: "lost?" }).then(
        () => null,
        (e) => e,
      );
      await new Promise((r) => setTimeout(r, 300)); // the edit reads version 1, then waits on the row lock
      await sql`update docs set version = version + 1, content = 'other' where id = ${page.id}`.execute(trx);
    });
    const err = (await edit) as ScaffoldError;
    expect(err).toBeInstanceOf(ScaffoldError);
    expect(err.code).toBe("CONFLICT");
    expect(err.hint).toContain("get_doc");
    expect(await svc.services.docs.getDoc(page.uri)).toMatchObject({ version: 2, content: "other" });
  });
});
