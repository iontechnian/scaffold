// DIAG-1: diagram docs created and read through Docs, with their content validated, and #node= /
// #edge= links resolved, on in-memory SQLite (or Postgres with SCAFFOLD_TEST_DATABASE_URL).
import { DocLinkResolver, docsModule } from "@scaffold/docs-core";
import { Scaffold, ScaffoldError, withNeeds } from "@scaffold/platform-core";
import { taskerModule } from "@scaffold/tasker-core";
import { afterEach, describe, expect, it } from "vitest";
import { diagramDocKinds, diagramModule, emptyDiagram } from "../src/index.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

/** The server's composition, trimmed to what diagrams need: Tasker, Docs with the diagram kind, and Diagram. */
async function open() {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const modules = [taskerModule, withNeeds(docsModule, { kinds: diagramDocKinds }), diagramModule] as const;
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

const overview = {
  format: "scaffold-diagram",
  version: 1,
  nodes: [
    { id: "api", label: "API", kind: "service", links: ["file://packages/scaffold-server"] },
    { id: "db", label: "Database", kind: "database" },
  ],
  edges: [{ id: "api-db", from: "api", to: "db", label: "reads/writes" }],
};

describe("the diagram doc kind", () => {
  it("creates and reads a diagram through Docs, stored with its defaults filled in", async () => {
    const svc = await open();
    const created = await svc.services.docs.createDoc({ collection: "arch", title: "System overview", kind: "diagram", content: JSON.stringify(overview) });
    const document = { ...overview, groups: [], layout: { nodes: {}, groups: {}, edges: {} } };
    expect(created).toMatchObject({ kind: "diagram", viewer: "diagram", uri: "doc://arch/system-overview", version: 1, document });
    const read = await svc.services.docs.getDoc("doc://arch/system-overview");
    expect(read.document).toEqual(document);
    expect(read.size).toBe(JSON.stringify(document).length);
    // A link's #node= points inside the diagram, which is read whole.
    expect((await svc.services.docs.getDoc("doc://arch/system-overview#node=api")).document).toEqual(document);

    const empty = await svc.services.docs.createDoc({ collection: "arch", title: "Blank", kind: "diagram" });
    expect(empty.document).toEqual(emptyDiagram());
  });

  it("refuses invalid content on create and update with the validation message", async () => {
    const svc = await open();
    const bad = { ...overview, edges: [{ id: "api-cache", from: "api", to: "cache" }] };
    const err = await rejects(svc.services.docs.createDoc({ collection: "arch", title: "Bad", kind: "diagram", content: JSON.stringify(bad) }), "VALIDATION");
    expect(err.message).toBe('Edge "api-cache" goes to "cache", which isn\'t a node of this diagram.');
    expect(err.hint).toContain('"cache"');
    await rejects(svc.services.docs.createDoc({ collection: "arch", title: "Bad", kind: "diagram", content: "not json" }), "VALIDATION");
    expect((await svc.services.docs.listTree({ collection: "arch" })).docs).toEqual([]);

    const doc = await svc.services.docs.createDoc({ collection: "arch", title: "Map", kind: "diagram", content: JSON.stringify(overview) });
    const dup = await rejects(svc.services.docs.updateDoc({ doc: doc.uri, content: JSON.stringify({ ...overview, nodes: [...overview.nodes, { id: "api", label: "Again" }] }) }), "VALIDATION");
    expect(dup.message).toContain('"api"');
    await rejects(svc.services.docs.updateDoc({ doc: doc.uri, append: "{}" }), "VALIDATION");
    await rejects(svc.services.docs.updateDoc({ doc: doc.uri, section: "x", section_content: "y" }), "VALIDATION");
    expect((await svc.services.docs.getDoc(doc.uri)).version).toBe(1);

    const next = { ...overview, nodes: [...overview.nodes, { id: "cache", label: "Cache" }] };
    const updated = await svc.services.docs.updateDoc({ doc: doc.uri, content: JSON.stringify(next), expected_version: 1 });
    expect(updated).toMatchObject({ version: 2, document: { nodes: next.nodes } });
  });

  it("resolves #node= and #edge= links to the node's or edge's label, and missing ones as missing", async () => {
    const svc = await open();
    const doc = await svc.services.docs.createDoc({ collection: "arch", title: "System overview", kind: "diagram", content: JSON.stringify(overview) });
    const page = await svc.services.docs.createDoc({ collection: "arch", title: "Notes", content: "## Storage\n\nText." });
    const uris = [
      "doc://arch/system-overview#node=api",
      `doc://arch/${doc.id}#node=db`,
      "doc://arch/system-overview#edge=api-db",
      "doc://arch/system-overview#node=cache",
      "doc://arch/system-overview#node=API",
      "doc://arch/system-overview#heading",
      "doc://arch/system-overview",
      "doc://arch/notes#Storage",
      "doc://arch/notes#node=api",
    ];
    const described = await svc.services.links.describe(uris);
    expect(described.get("doc://arch/system-overview#node=api")).toMatchObject({
      exists: true,
      kind: "diagram-node",
      title: "API",
      readable: "doc://arch/system-overview#node=api",
      stable: `${doc.stable_uri}#node=api`,
    });
    expect(described.get(`doc://arch/${doc.id}#node=db`)).toMatchObject({ exists: true, title: "Database", readable: "doc://arch/system-overview#node=db" });
    expect(described.get("doc://arch/system-overview#edge=api-db")).toMatchObject({ exists: true, kind: "diagram-edge", title: "reads/writes" });
    for (const missing of ["#node=cache", "#node=API", "#heading"]) expect(described.get(`doc://arch/system-overview${missing}`)!.exists).toBe(false);
    expect(described.get("doc://arch/system-overview")).toMatchObject({ exists: true, kind: "doc", title: "System overview" });
    // Markdown pages keep checking their headings through their own kind.
    expect(described.get("doc://arch/notes#Storage")).toMatchObject({ exists: true, kind: "doc", readable: `${page.uri}#storage` });
    expect(described.get("doc://arch/notes#node=api")!.exists).toBe(false);

    await expect(svc.services.links.normalize(["doc://arch/system-overview#node=api"], "stable")).resolves.toEqual(new Map([["doc://arch/system-overview#node=api", `${doc.stable_uri}#node=api`]]));
    await expect(svc.services.links.normalize(["doc://arch/system-overview#node=gone"], "stable")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("leaves diagram fragments unchecked where the diagram kind isn't loaded", async () => {
    const svc = await open();
    await svc.services.docs.createDoc({ collection: "arch", title: "Map", kind: "diagram", content: JSON.stringify(overview) });
    // Docs' resolver as a bare docsModule builds it: no contributed kinds.
    const bare = new DocLinkResolver();
    const described = await bare.describe(svc.db, [bare.parse("doc://arch/map#node=nope")]);
    expect(described.get("doc://arch/map#node=nope")).toMatchObject({ kind: "doc", title: "Map", readable: "doc://arch/map#node=nope" });
  });
});
