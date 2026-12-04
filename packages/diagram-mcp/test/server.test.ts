// DIAG-4: Diagram's MCP module composed after Tasker's and Docs', as the server composes it: an agent
// builds a small architecture diagram and reads it back as an outline in a few calls.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { diagramDocKinds, diagramModule } from "@scaffold/diagram-core";
import { DocsContentPort, docsModule } from "@scaffold/docs-core";
import { Scaffold, withNeeds } from "@scaffold/platform-core";
import { createMcpServer } from "@scaffold/platform-mcp";
import { taskerModule } from "@scaffold/tasker-core";
import { taskerMcp } from "@scaffold/tasker-mcp";
import { afterEach, describe, expect, it } from "vitest";
import { DIAGRAM_INSTRUCTIONS, diagramMcp } from "../src/index.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function connect() {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const modules = [taskerModule, withNeeds(docsModule, { kinds: diagramDocKinds }), withNeeds(diagramModule, { docs: new DocsContentPort() })] as const;
  const svc = await Scaffold.open({ modules, databaseUrl: db.url, actor: { id: "tester", kind: "agent" } });
  cleanups.push(() => svc.close());
  await svc.services.collections.createCollection({ key: "arch", name: "Architecture" });
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  await (await createMcpServer(svc, [taskerMcp, diagramMcp])).connect(serverSide);
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientSide);
  cleanups.push(() => client.close());
  const text = async (name: string, args: Record<string, unknown> = {}) => {
    const res = await client.callTool({ name, arguments: args });
    return { isError: !!res.isError, text: (res.content as { text: string }[])[0]!.text };
  };
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const res = await text(name, args);
    return { isError: res.isError, data: JSON.parse(res.text) };
  };
  return { svc, client, call, text };
}

describe("diagrams over MCP", () => {
  it("lists Diagram's tools after Tasker's, with every input field described, and its instructions section last", async () => {
    const { client } = await connect();
    const tools = (await client.listTools()).tools;
    expect(tools.slice(-3).map((t) => t.name)).toEqual(["get_diagram", "create_diagram", "edit_diagram"]);
    for (const tool of tools.slice(-3)) {
      for (const [field, schema] of Object.entries(tool.inputSchema.properties ?? {})) {
        expect((schema as { description?: string }).description, `${tool.name}.${field}`).toBeTruthy();
      }
    }
    expect(client.getInstructions()!.endsWith(DIAGRAM_INSTRUCTIONS)).toBe(true);
  });

  it("builds a small architecture diagram and reads it back as an outline", async () => {
    const { call, text } = await connect();
    const created = await call("create_diagram", {
      collection: "arch",
      title: "System overview",
      groups: [{ id: "server", label: "Server", description: "The one Node process." }],
      nodes: [
        { id: "api", label: "HTTP API", kind: "service", group: "server", links: ["file://packages/scaffold-server"] },
        { id: "db", label: "Database", kind: "database" },
      ],
      edges: [{ id: "api-db", from: "api", to: "db", label: "SQL", kind: "writes" }],
    });
    expect(created).toEqual({
      isError: false,
      data: { uri: "doc://arch/system-overview", stable_uri: expect.stringMatching(/^doc:\/\/arch\/doc_/), title: "System overview", version: 1, summary: "added group Server; added nodes HTTP API, Database; connected HTTP API to Database" },
    });

    const edited = await call("edit_diagram", {
      doc: "doc://arch/system-overview",
      expected_version: 1,
      ops: [
        { op: "add_node", id: "web", label: "React app", kind: "ui" },
        { op: "add_edge", id: "web-api", from: "web", to: "api", label: "HTTP /api", kind: "calls" },
      ],
    });
    expect(edited.data).toMatchObject({ version: 2, changed: true, summary: "added node React app; connected React app to HTTP API" });
    expect(edited.data).not.toHaveProperty("document");

    const outline = await text("get_diagram", { doc: "arch/system-overview" });
    expect(outline).toEqual({
      isError: false,
      text: [
        "Diagram: System overview (doc://arch/system-overview), version 2, 3 nodes, 2 edges, 1 group",
        "",
        "[group server] Server: The one Node process.",
        "  api (service): HTTP API links: file://packages/scaffold-server",
        "db (database): Database",
        "web (ui): React app",
        "",
        "api -> db : SQL (writes) [edge api-db]",
        "web -> api : HTTP /api (calls) [edge web-api]",
      ].join("\n"),
    });
    const node = await text("get_diagram", { doc: "doc://arch/system-overview#node=api" });
    expect(node.text).toContain("incoming:\n- web -> api : HTTP /api (calls) [edge web-api]");
    const json = await call("get_diagram", { doc: "arch/system-overview", format: "json" });
    expect(json.data).toMatchObject({ version: 2, document: { nodes: [{ id: "api" }, { id: "db" }, { id: "web" }] } });
    expect(json.data.document).not.toHaveProperty("layout");
  });

  it("returns errors with hints: a stale version, an unknown scheme, a missing node", async () => {
    const { call } = await connect();
    await call("create_diagram", { collection: "arch", title: "Overview", nodes: [{ id: "api", label: "API" }] });
    const stale = await call("edit_diagram", { doc: "arch/overview", expected_version: 7, ops: [{ op: "remove_node", id: "api" }] });
    expect(stale).toMatchObject({ isError: true, data: { error: "CONFLICT", hint: expect.stringContaining("get_diagram") } });
    const scheme = await call("edit_diagram", { doc: "arch/overview", ops: [{ op: "update_node", id: "api", links: ["jira://X-1"] }] });
    expect(scheme).toMatchObject({ isError: true, data: { error: "VALIDATION", hint: expect.stringContaining("task://") } });
    const node = await call("get_diagram", { doc: "arch/overview", node: "nope" });
    expect(node).toMatchObject({ isError: true, data: { error: "NOT_FOUND", hint: expect.stringContaining("api") } });
  });

  it("attributes edits to a persona", async () => {
    const { call, svc } = await connect();
    await call("register_agent", { id: "architect", display_name: "Architect" });
    await call("create_diagram", { collection: "arch", title: "Overview", actor: "architect" });
    await call("edit_diagram", { doc: "arch/overview", ops: [{ op: "add_node", id: "api", label: "API" }], actor: "architect" });
    const { entries } = await svc.services.activity.getActivity({ subject: "doc://arch/" });
    expect(entries.filter((e) => e.action !== "collection_created").map((e) => [e.action, e.actor, e.via])).toEqual([
      ["doc_created", "architect", "tester"],
      ["diagram_edited", "architect", "tester"],
    ]);
  });
});
