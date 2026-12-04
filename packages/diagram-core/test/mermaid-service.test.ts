// DIAG-5: create_diagram from Mermaid and get_diagram's mermaid form, through DiagramService on
// in-memory SQLite (or Postgres with SCAFFOLD_TEST_DATABASE_URL).
import { DocsContentPort, docsModule } from "@scaffold/docs-core";
import { Scaffold, ScaffoldError, withNeeds } from "@scaffold/platform-core";
import { taskerModule } from "@scaffold/tasker-core";
import { afterEach, describe, expect, it } from "vitest";
import { diagramDocKinds, diagramModule, importMermaid, type DiagramDocument } from "../src/index.js";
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

const FLOWCHART = `flowchart LR
  subgraph server[Server]
    api[HTTP API]
  end
  db[(Database)]
  web --> api
  api -->|reads/writes| db`;

describe("create_diagram from Mermaid", () => {
  it("imports the flowchart, places every node and group, and reads back as Mermaid", async () => {
    const svc = await open();
    const created = await svc.services.diagrams.createDiagram({ collection: "arch", title: "Overview", mermaid: FLOWCHART }, svc.services.docs);
    expect(created).toMatchObject({ uri: "doc://arch/overview", version: 1, summary: "added group Server; added nodes HTTP API, Database, web; connected web to HTTP API, HTTP API to Database" });

    const doc = (await svc.services.docs.getDoc("doc://arch/overview")).document as DiagramDocument;
    expect(Object.keys(doc.layout.nodes).sort()).toEqual(["api", "db", "web"]);
    expect(Object.keys(doc.layout.groups)).toEqual(["server"]);
    expect(doc.nodes.find((n) => n.id === "db")!.kind).toBe("database");

    const mermaid = await svc.services.diagrams.getDiagram({ doc: created.uri, format: "mermaid" });
    expect(typeof mermaid).toBe("string");
    expect(mermaid).toMatch(/^flowchart TD\n {2}%% Overview \(doc:\/\/arch\/overview\), version 1\n/);
    // Round trip through the stored diagram: the same nodes, edges, labels and groups.
    const again = importMermaid(mermaid as string);
    const first = importMermaid(FLOWCHART);
    const sorted = <T extends { id: string }>(xs: T[]) => [...xs].sort((a, b) => a.id.localeCompare(b.id));
    expect(sorted(again.nodes)).toEqual(sorted(first.nodes));
    expect(again.edges).toEqual(first.edges);
    expect(again.groups).toEqual(first.groups);
  });

  it("writes links in their readable form in the export's comments", async () => {
    const svc = await open();
    await svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
    await svc.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Auth" }] });
    const created = await svc.services.diagrams.createDiagram({ collection: "arch", title: "Auth", nodes: [{ id: "auth", label: "Auth", links: ["task://WEB-1"] }] }, svc.services.docs);
    const mermaid = (await svc.services.diagrams.getDiagram({ doc: created.uri, format: "mermaid" })) as string;
    expect(mermaid).toContain("%% node auth: links task://WEB-1");
  });

  it("refuses Mermaid together with nodes, and Mermaid it can't read, creating nothing", async () => {
    const svc = await open();
    await rejects(svc.services.diagrams.createDiagram({ collection: "arch", title: "X", mermaid: FLOWCHART, nodes: [{ id: "a", label: "A" }] }, svc.services.docs), "VALIDATION");
    const err = await rejects(svc.services.diagrams.createDiagram({ collection: "arch", title: "X", mermaid: "flowchart TD\n  a --> b\n  click a callback" }, svc.services.docs), "VALIDATION");
    expect(err.message).toMatch(/^Mermaid line 3 /);
    expect((await svc.services.docs.listTree({ collection: "arch" })).docs).toEqual([]);
  });

  it("refuses the mermaid form for one node", async () => {
    const svc = await open();
    const created = await svc.services.diagrams.createDiagram({ collection: "arch", title: "Overview", mermaid: FLOWCHART }, svc.services.docs);
    await rejects(svc.services.diagrams.getDiagram({ doc: `${created.uri}#node=api`, format: "mermaid" }), "VALIDATION");
  });
});
