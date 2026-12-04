// DIAG-4: reading a diagram (getDiagram, get_doc's outline), building a new one's content, and the
// link checks ops go through, on in-memory SQLite (or Postgres with SCAFFOLD_TEST_DATABASE_URL).
import { DocsContentPort, docsModule } from "@scaffold/docs-core";
import { Scaffold, ScaffoldError, withNeeds } from "@scaffold/platform-core";
import { taskerModule } from "@scaffold/tasker-core";
import { afterEach, describe, expect, it } from "vitest";
import { diagramDocKinds, diagramModule, type DiagramJsonDTO, type DiagramNodeJsonDTO } from "../src/index.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function open() {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const modules = [taskerModule, withNeeds(docsModule, { kinds: diagramDocKinds }), withNeeds(diagramModule, { docs: new DocsContentPort() })] as const;
  const svc = await Scaffold.open({ modules, databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
  cleanups.push(() => svc.close());
  await svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
  const { created } = await svc.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Auth middleware" }] });
  await svc.services.collections.createCollection({ key: "arch", name: "Architecture" });
  return { svc, taskId: created[0]!.id };
}

/** Creates a diagram the way create_diagram does: Diagram builds the content, Docs creates the doc. */
async function create(svc: Awaited<ReturnType<typeof open>>["svc"], parts: Parameters<typeof svc.services.diagrams.newContent>[0]) {
  const { content, summary } = await svc.services.diagrams.newContent(parts);
  const doc = await svc.services.docs.createDoc({ collection: "arch", title: "System overview", kind: "diagram", content });
  return { doc, summary };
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

describe("a new diagram's content", () => {
  it("applies groups, nodes and edges as add ops, places them and says what it holds", async () => {
    const { svc } = await open();
    const { doc, summary } = await create(svc, {
      groups: [{ id: "server", label: "Server" }],
      nodes: [
        { id: "api", label: "API", kind: "service", group: "server" },
        { id: "db", label: "Database", kind: "database" },
      ],
      edges: [{ id: "api-db", from: "api", to: "db", kind: "writes" }],
    });
    expect(summary).toBe("added group Server; added nodes API, Database; connected API to Database");
    expect(Object.keys((doc.document as { layout: { nodes: object } }).layout.nodes).sort()).toEqual(["api", "db"]);
    const log = await svc.services.activity.getActivity({ subject: "doc://arch/" });
    expect(log.entries.map((e) => e.action)).toContain("doc_created");
  });

  it("is an empty diagram without parts, and refuses bad ones with the op named", async () => {
    const { svc } = await open();
    expect(JSON.parse((await svc.services.diagrams.newContent({})).content)).toMatchObject({ nodes: [], edges: [], groups: [] });
    const err = await rejects(svc.services.diagrams.newContent({ edges: [{ id: "e", from: "a", to: "b" }] }), "VALIDATION");
    expect(err.message).toMatch(/"a"/);
  });
});

describe("links in ops", () => {
  it("stores links to existing objects in their stable form, keeps missing ones, and shows the readable form", async () => {
    const { svc, taskId } = await open();
    const { doc } = await create(svc, { nodes: [{ id: "api", label: "API", links: ["task://WEB-1", "task://WEB-99", "file://packages/scaffold-server"] }] });
    expect((doc.document as { nodes: { links: string[] }[] }).nodes[0]!.links).toEqual([`task://${taskId}`, "task://WEB-99", "file://packages/scaffold-server"]);

    const outline = (await svc.services.diagrams.getDiagram({ doc: doc.uri })) as string;
    expect(outline).toContain("api: API links: task://WEB-1, task://WEB-99 (missing), file://packages/scaffold-server");
    const json = (await svc.services.diagrams.getDiagram({ doc: doc.uri, format: "json" })) as DiagramJsonDTO;
    expect(json.document.nodes[0]!.links).toEqual(["task://WEB-1", "task://WEB-99", "file://packages/scaffold-server"]);
    expect(json.missing_links).toEqual(["task://WEB-99"]);
    expect(json).not.toHaveProperty("document.layout");
  });

  it("checks links that edit ops set the same way, and refuses an unknown scheme naming the op", async () => {
    const { svc, taskId } = await open();
    const { doc } = await create(svc, { nodes: [{ id: "api", label: "API" }] });
    const edit = await svc.services.diagrams.applyOps({ doc: doc.uri, ops: [{ op: "update_node", id: "api", links: ["task://WEB-1"] }] });
    expect(edit.document.nodes[0]!.links).toEqual([`task://${taskId}`]);
    const err = await rejects(svc.services.diagrams.applyOps({ doc: doc.uri, ops: [{ op: "add_node", id: "x", label: "X" }, { op: "add_node", id: "y", label: "Y", links: ["jira://X-1"] }] }), "VALIDATION");
    expect(err.message).toBe('Op 2 (add_node "y"): Unknown link scheme "jira" in "jira://X-1".');
    expect(err.hint).toMatch(/task:\/\//);
  });
});

describe("links in content written whole", () => {
  const content = (links: string[]) => JSON.stringify({ format: "scaffold-diagram", version: 1, nodes: [{ id: "api", label: "API", links }], edges: [{ id: "e", from: "api", to: "api", links }] });
  const linksOf = (doc: { document?: unknown }) => {
    const d = doc.document as { nodes: { links: string[] }[]; edges: { links: string[] }[] };
    return [d.nodes[0]!.links, d.edges[0]!.links];
  };

  it("are checked and stored stable on create_doc and update_doc, as ops' links are", async () => {
    const { svc, taskId } = await open();
    const created = await svc.services.docs.createDoc({ collection: "arch", title: "Map", kind: "diagram", content: content(["task://WEB-1", "task://WEB-99"]) });
    const full = await svc.services.docs.getDoc(created.uri, undefined, { full: true });
    expect(linksOf(full)).toEqual([[`task://${taskId}`, "task://WEB-99"], [`task://${taskId}`, "task://WEB-99"]]);

    const err = await rejects(svc.services.docs.updateDoc({ doc: created.uri, content: content(["jira://X-1"]) }), "VALIDATION");
    expect(err.message).toBe('Node "api": Unknown link scheme "jira" in "jira://X-1".');
    await rejects(svc.services.docs.createDoc({ collection: "arch", title: "Bad", kind: "diagram", content: content(["jira://X-1"]) }), "VALIDATION");

    await svc.services.docs.updateDoc({ doc: created.uri, content: content(["task://WEB-1", `task://${taskId}`]) });
    expect(linksOf(await svc.services.docs.getDoc(created.uri, undefined, { full: true }))).toEqual([[`task://${taskId}`], [`task://${taskId}`]]);
  });

  it("drops a link an op gives twice in two forms", async () => {
    const { svc, taskId } = await open();
    const { doc } = await create(svc, { nodes: [{ id: "api", label: "API", links: ["task://WEB-1", `task://${taskId}`] }] });
    expect((doc.document as { nodes: { links: string[] }[] }).nodes[0]!.links).toEqual([`task://${taskId}`]);
    const edit = await svc.services.diagrams.applyOps({ doc: doc.uri, ops: [{ op: "update_node", id: "api", links: [`task://${taskId}`, "task://WEB-1", "file://a", "file://a"] }] });
    expect(edit.document.nodes[0]!.links).toEqual([`task://${taskId}`, "file://a"]);
  });
});

describe("DiagramService.createDiagram", () => {
  it("builds the content and creates the doc through Docs' service, logging doc_created", async () => {
    const { svc } = await open();
    const created = await svc.services.diagrams.createDiagram(
      { collection: "arch", title: "Payments", nodes: [{ id: "api", label: "API" }, { id: "db", label: "DB" }], edges: [{ id: "e", from: "api", to: "db" }] },
      svc.services.docs,
    );
    expect(created).toMatchObject({ uri: "doc://arch/payments", title: "Payments", version: 1, summary: "added nodes API, DB; connected API to DB" });
    expect(created.stable_uri).toMatch(/^doc:\/\/arch\/doc_/);
    const log = await svc.services.activity.getActivity({ subject: created.stable_uri });
    expect(log.entries.map((e) => e.action)).toEqual(["doc_created"]);
  });
});

describe("DiagramService.getDiagram", () => {
  it("returns one node in full, by `node` or a #node= link, as outline or JSON", async () => {
    const { svc } = await open();
    const { doc } = await create(svc, {
      nodes: [
        { id: "api", label: "API", description: "Routes. Auth." },
        { id: "db", label: "DB" },
      ],
      edges: [{ id: "api-db", from: "api", to: "db" }],
    });
    const byNode = await svc.services.diagrams.getDiagram({ doc: doc.uri, node: "api" });
    expect(byNode).toBe(await svc.services.diagrams.getDiagram({ doc: `${doc.uri}#node=api` }));
    expect(byNode).toContain("description:\nRoutes. Auth.");
    const json = (await svc.services.diagrams.getDiagram({ doc: doc.stable_uri, node: "db", format: "json" })) as DiagramNodeJsonDTO;
    expect(json).toMatchObject({ node: { id: "db" }, incoming: [{ id: "api-db" }], outgoing: [] });

    const missing = await rejects(svc.services.diagrams.getDiagram({ doc: doc.uri, node: "API" }), "NOT_FOUND");
    expect(missing.hint).toContain("api, db");
    await rejects(svc.services.diagrams.getDiagram({ doc: `${doc.uri}#edge=api-db` }), "VALIDATION");
    await rejects(svc.services.diagrams.getDiagram({ doc: `${doc.uri}#node=api`, node: "db" }), "VALIDATION");
  });

  it("refuses a markdown doc and says how to repair one it can't read", async () => {
    const { svc } = await open();
    const page = await svc.services.docs.createDoc({ collection: "arch", title: "Notes" });
    await rejects(svc.services.diagrams.getDiagram({ doc: page.uri }), "VALIDATION");
    const { doc } = await create(svc, {});
    await svc.db.updateTable("docs").set({ content: "{not json" }).where("id", "=", doc.id).execute();
    const err = await rejects(svc.services.diagrams.getDiagram({ doc: doc.uri }), "VALIDATION");
    expect(err.hint).toMatch(/update_doc/);
  });
});

describe("get_doc on a diagram", () => {
  it("includes the outline next to the document", async () => {
    const { svc } = await open();
    const { doc } = await create(svc, { nodes: [{ id: "api", label: "API", links: ["task://WEB-1"] }] });
    const read = await svc.services.docs.getDoc(doc.uri);
    expect(read.outline).toBe(await svc.services.diagrams.getDiagram({ doc: doc.uri }));
    expect(read.outline).toContain("api: API links: task://WEB-1");
    expect(read.document).toMatchObject({ nodes: [{ id: "api" }] });
  });
});
