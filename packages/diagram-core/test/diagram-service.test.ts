// DIAG-2: DiagramService.applyOps through Docs, on in-memory SQLite (or Postgres with
// SCAFFOLD_TEST_DATABASE_URL): one transaction, the version bumped, one activity entry by label,
// CONFLICT for a stale version, and new nodes placed by placeNew (DIAG-3) before saving.
import { DocsContentPort, docsModule } from "@scaffold/docs-core";
import { Scaffold, ScaffoldError, withNeeds } from "@scaffold/platform-core";
import { taskerModule } from "@scaffold/tasker-core";
import { afterEach, describe, expect, it } from "vitest";
import { diagramDocKinds, diagramModule } from "../src/index.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

/** The server's composition, trimmed to what diagrams need. */
async function open(diagram = withNeeds(diagramModule, { docs: new DocsContentPort() })) {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const modules = [taskerModule, withNeeds(docsModule, { kinds: diagramDocKinds }), diagram] as const;
  const svc = await Scaffold.open({ modules, databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
  cleanups.push(() => svc.close());
  await svc.services.collections.createCollection({ key: "arch", name: "Architecture" });
  const created = await svc.services.docs.createDoc({
    collection: "arch",
    title: "System overview",
    kind: "diagram",
    content: JSON.stringify({ format: "scaffold-diagram", version: 1, nodes: [{ id: "api", label: "API" }], layout: { nodes: { api: { x: 0, y: 0 } } } }),
  });
  return { svc, created };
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

describe("DiagramService.applyOps", () => {
  it("says to repair a stored diagram it can't read with update_doc", async () => {
    const { svc, created } = await open();
    await svc.db.updateTable("docs").set({ content: "{not json" }).where("id", "=", created.id).execute();
    const err = await rejects(svc.services.diagrams.applyOps({ doc: created.id, ops: [{ op: "add_node", id: "a", label: "A" }] }), "VALIDATION");
    expect(err.message).toMatch(/^The stored diagram arch\/system-overview can't be read: /);
    expect(err.hint).toMatch(/update_doc/);
  });

  it("applies ops, bumps the version and logs one entry by label", async () => {
    const { svc, created } = await open();
    const ops = [
      { op: "add_node", id: "auth", label: "Auth service" },
      { op: "add_node", id: "tokens", label: "Token store", kind: "database" },
      { op: "add_edge", id: "api-auth", from: "api", to: "auth" },
    ];
    const edit = await svc.services.diagrams.applyOps({ doc: "doc://arch/system-overview", ops, expected_version: created.version });
    expect(edit).toMatchObject({ uri: "doc://arch/system-overview", version: created.version + 1, changed: true, summary: "added nodes Auth service, Token store; connected API to Auth service" });
    expect(edit.document.nodes.map((n) => n.id)).toEqual(["api", "auth", "tokens"]);
    // New nodes are placed (placeNew); the existing one keeps its own position.
    expect(Object.keys(edit.document.layout.nodes).sort()).toEqual(["api", "auth", "tokens"]);
    expect(edit.document.layout.nodes.api).toEqual({ x: 0, y: 0 });

    const read = await svc.services.docs.getDoc("doc://arch/system-overview");
    expect(read.version).toBe(edit.version);
    expect(read.document).toEqual(edit.document);
    expect(read.updated_by).toBe("elly");

    const log = await svc.services.activity.getActivity({ subject: "doc://arch/" });
    const entry = log.entries.find((e) => e.action === "diagram_edited")!;
    expect(entry.summary).toBe("elly edited diagram arch/system-overview: added nodes Auth service, Token store; connected API to Auth service");
    expect(entry.subject).toBe(created.stable_uri);
    expect(entry.changes).toMatchObject({ nodes: [1, 3], edges: [0, 1] });
    expect(log.entries.filter((e) => e.action === "diagram_edited")).toHaveLength(1);
  });

  it("places added nodes and groups without moving existing ones", async () => {
    const { svc, created } = await open();
    await svc.services.diagrams.applyOps({ doc: created.id, ops: [{ op: "add_node", id: "web", label: "Web" }, { op: "move", id: "web", x: 300, y: 40, w: 150 }] });
    const before = (await svc.services.docs.getDoc(created.id)).document as { layout: { nodes: Record<string, unknown> } };
    const edit = await svc.services.diagrams.applyOps({
      doc: created.id,
      ops: [
        { op: "add_group", id: "backend", label: "Backend" },
        { op: "add_node", id: "auth", label: "Auth service", group: "backend" },
        { op: "add_node", id: "store", label: "Token store", group: "backend" },
        { op: "add_edge", id: "api-auth", from: "api", to: "auth" },
        { op: "add_edge", id: "auth-store", from: "auth", to: "store" },
      ],
    });
    const { nodes, groups } = edit.document.layout;
    expect(nodes.api).toEqual(before.layout.nodes.api);
    expect(nodes.web).toEqual(before.layout.nodes.web);
    for (const id of ["auth", "store"]) expect(nodes[id]).toMatchObject({ x: expect.any(Number), y: expect.any(Number) });
    expect(groups.backend).toMatchObject({ x: expect.any(Number), y: expect.any(Number), w: expect.any(Number), h: expect.any(Number) });
    // The summary is about the ops; placement isn't reported as a layout change.
    expect(edit.summary).toBe("added group Backend; added nodes Auth service, Token store; connected API to Auth service, Auth service to Token store");
    expect((await svc.services.docs.getDoc(created.id)).document).toEqual(edit.document);
  });

  it("works without expected_version, and by id or key/slug", async () => {
    const { svc, created } = await open();
    const first = await svc.services.diagrams.applyOps({ doc: created.id, ops: [{ op: "update_node", id: "api", description: "HTTP API." }] });
    expect(first.version).toBe(2);
    const second = await svc.services.diagrams.applyOps({ doc: "arch/system-overview", ops: [{ op: "move", id: "api", x: 10 }] });
    expect(second).toMatchObject({ version: 3, summary: "rearranged the layout (1 node)" });
  });

  it("refuses a stale version with CONFLICT and a hint, applying nothing", async () => {
    const { svc, created } = await open();
    await svc.services.diagrams.applyOps({ doc: created.id, ops: [{ op: "add_node", id: "a", label: "A" }], expected_version: 1 });
    const err = await rejects(svc.services.diagrams.applyOps({ doc: created.id, ops: [{ op: "add_node", id: "b", label: "B" }], expected_version: 1 }), "CONFLICT");
    expect(err.message).toBe("Diagram arch/system-overview has changed (version 2, you expected 1).");
    expect(err.hint).toMatch(/Re-read it with get_diagram.*expected_version 2/);
    const read = await svc.services.docs.getDoc(created.id);
    expect(read.version).toBe(2);
    expect((read.document as { nodes: unknown[] }).nodes).toHaveLength(2);
  });

  it("applies nothing and logs nothing when an op fails or nothing changes", async () => {
    const { svc, created } = await open();
    await rejects(svc.services.diagrams.applyOps({ doc: created.id, ops: [{ op: "add_node", id: "a", label: "A" }, { op: "remove_node", id: "ghost" }] }), "NOT_FOUND");
    const same = await svc.services.diagrams.applyOps({ doc: created.id, ops: [{ op: "update_node", id: "api", label: "API" }] });
    expect(same).toMatchObject({ version: 1, changed: false, summary: null });
    expect((await svc.services.docs.getDoc(created.id)).version).toBe(1);
    const log = await svc.services.activity.getActivity({ subject: "doc://arch/" });
    expect(log.entries.some((e) => e.action === "diagram_edited")).toBe(false);
  });

  it("refuses docs that aren't diagrams, missing docs, and a server without Docs' port", async () => {
    const { svc } = await open();
    await svc.services.docs.createDoc({ collection: "arch", title: "Notes", content: "# Notes" });
    expect((await rejects(svc.services.diagrams.applyOps({ doc: "arch/notes", ops: [{ op: "add_node", id: "a", label: "A" }] }), "VALIDATION")).message).toMatch(/is a markdown doc, not a diagram/);
    await rejects(svc.services.diagrams.applyOps({ doc: "arch/nope", ops: [{ op: "add_node", id: "a", label: "A" }] }), "NOT_FOUND");

    const fragment = await rejects(svc.services.diagrams.applyOps({ doc: "doc://arch/notes#node=api", ops: [{ op: "remove_node", id: "api" }] }), "VALIDATION");
    expect(fragment.hint).toMatch(/Drop the #node=/);

    const bare = await open(diagramModule);
    await rejects(bare.svc.services.diagrams.applyOps({ doc: bare.created.id, ops: [{ op: "add_node", id: "a", label: "A" }] }), "VALIDATION");
  });
});
