// PLAT-7: the server composes modules (src/modules.ts). Opening it must give every module's
// services, links across modules, and an /mcp server that still serves, unchanged, everything the
// server served before (tasker-mcp's `createMcpServer`, Tasker alone), with Docs' tools and
// instructions section after Tasker's (DOCS-1). DOCS-11: one server named `scaffold` on stdio and
// /mcp, with stdio's variants (Docs' upload_file) and the SCAFFOLD_MCP_MODULES filter. DIAG-4:
// Diagram's tools and section after Docs'. GH-2: GitHub loaded after Diagram. RUN-3: the runner module last. RUN-4: its list_runs tool and section after GitHub's.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ActorInput } from "@scaffold/platform-core";
import { ScaffoldError } from "@scaffold/platform-core";
import { createMcpServer } from "@scaffold/platform-mcp";
import { DIAGRAM_INSTRUCTIONS } from "@scaffold/diagram-mcp";
import { GITHUB_INSTRUCTIONS } from "@scaffold/github-mcp";
import { RUNNER_INSTRUCTIONS } from "@scaffold/runner-mcp";
import { DOCS_INSTRUCTIONS } from "@scaffold/docs-mcp";
import { TaskerService } from "@scaffold/tasker-core";
import { createMcpServer as taskerOnlyMcpServer } from "@scaffold/tasker-mcp";
import { afterEach, describe, expect, it } from "vitest";
import { coreModules, mcpModules, mcpServerInfo, openServer, servedMcpModules, serverModules, stdioMcpModules } from "../src/modules.js";
// The shared test-database helper (in-memory SQLite, or a fresh Postgres schema with SCAFFOLD_TEST_DATABASE_URL).
import { freshDatabase } from "../../tasker-core/test/db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function open(actor: ActorInput = { id: "elly", kind: "human" }) {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const svc = await openServer({ databaseUrl: db.url, actor });
  cleanups.push(() => svc.close());
  return { svc, url: db.url };
}

async function connect(server: Promise<McpServer>) {
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  await (await server).connect(serverSide);
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientSide);
  cleanups.push(() => client.close());
  return client;
}

/** Everything a client sees before calling anything, including each tool's description and input schema. */
async function surface(client: Client) {
  return {
    server: client.getServerVersion(),
    instructions: client.getInstructions(),
    tools: (await client.listTools()).tools,
    templates: (await client.listResourceTemplates()).resourceTemplates,
    resources: (await client.listResources()).resources,
    prompts: (await client.listPrompts()).prompts,
  };
}

describe("the server's composition", () => {
  it("lists each module once, Tasker first, with its core and MCP parts named alike", () => {
    expect(serverModules.map((m) => [m.core.name, "mcp" in m ? m.mcp.name : null])).toEqual([
      ["tasker", "tasker"],
      ["docs", "docs"],
      ["diagram", "diagram"],
      ["github", "github"],
      ["runner", "runner"],
    ]);
    expect(coreModules.map((m) => m.name)).toEqual(mcpModules.map((m) => m.name));
  });

  it("opens the database with every module and serves the platform's and every module's services", async () => {
    const { svc } = await open();
    expect(Object.keys(svc.services)).toEqual(expect.arrayContaining(["actors", "tokens", "activity", "links", "tasks", "taskWrites", "spaces", "playbooks", "collections", "docs"]));

    await svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
    const { created } = await svc.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "First" }] });
    const links = await svc.services.links.describe(["task://WEB-1", "space://WEB", "https://example.com"]);
    expect(links.get("task://WEB-1")).toMatchObject({ exists: true, title: "First", stable: `task://${created[0]!.id}`, readable: "task://WEB-1" });
    expect(links.get("space://WEB")).toMatchObject({ exists: true, readable: "space://WEB" });
    expect(links.get("https://example.com")).toMatchObject({ checked: false, exists: null });
  });

  it("loads Diagram's doc kind into Docs, so diagram docs are validated and their node links resolve", async () => {
    const { svc } = await open();
    await svc.services.collections.createCollection({ key: "arch", name: "Architecture" });
    const content = JSON.stringify({ format: "scaffold-diagram", version: 1, nodes: [{ id: "api", label: "API" }] });
    const doc = await svc.services.docs.createDoc({ collection: "arch", title: "Overview", kind: "diagram", content });
    expect(doc).toMatchObject({ kind: "diagram", viewer: "diagram", document: { nodes: [{ id: "api", label: "API" }] } });
    await expect(svc.services.docs.createDoc({ collection: "arch", title: "Bad", kind: "diagram", content: "{}" })).rejects.toMatchObject({ code: "VALIDATION" });
    const links = await svc.services.links.describe(["doc://arch/overview#node=api", "doc://arch/overview#node=web"]);
    expect(links.get("doc://arch/overview#node=api")).toMatchObject({ exists: true, kind: "diagram-node", title: "API" });
    expect(links.get("doc://arch/overview#node=web")!.exists).toBe(false);
  });

  it("serves Tasker's /mcp surface unchanged, followed by Docs', Diagram's, GitHub's and the runner module's tools, Docs' resource and their sections", async () => {
    const { svc, url } = await open({ id: "tester", kind: "agent" });
    const before = await TaskerService.open({ databaseUrl: url, actor: { id: "tester", kind: "agent" } });
    cleanups.push(() => before.close());

    const composed = await surface(await connect(createMcpServer(svc, mcpModules, mcpServerInfo)));
    const taskerOnly = await surface(await connect(taskerOnlyMcpServer(before)));
    const docsTools = ["list_docs", "get_doc", "create_doc", "update_doc", "search_docs", "create_collection", "update_collection", "create_asset", "request_upload", "attach", "detach", "list_attachments"];
    const diagramTools = ["get_diagram", "create_diagram", "edit_diagram"];
    const githubTools = ["link_pull_request", "unlink_pull_request"];
    const runnerTools = ["list_runs"];
    expect(composed.tools.map((t) => t.name)).toEqual([...taskerOnly.tools.map((t) => t.name), ...docsTools, ...diagramTools, ...githubTools, ...runnerTools]);
    expect(composed.templates.map((t) => t.uriTemplate)).toEqual([...taskerOnly.templates.map((t) => t.uriTemplate), "doc://{collection}/{slug}"]);
    expect({
      ...composed,
      tools: composed.tools.slice(0, -(docsTools.length + diagramTools.length + githubTools.length + runnerTools.length)),
      templates: composed.templates.slice(0, -1),
      instructions: taskerOnly.instructions,
    }).toEqual(taskerOnly);
    expect(composed.instructions).toBe(`${taskerOnly.instructions}\n\n${DOCS_INSTRUCTIONS}\n\n${DIAGRAM_INSTRUCTIONS}\n\n${GITHUB_INSTRUCTIONS}\n\n${RUNNER_INSTRUCTIONS}`);
    expect(composed.server).toEqual({ name: "scaffold", version: "0.3.0" });
  });

  it("runs /mcp tools as the caller, with personas attributed through `via`", async () => {
    const { svc } = await open({ id: "tester", kind: "agent" });
    const client = await connect(createMcpServer(svc, mcpModules, mcpServerInfo));
    await client.callTool({ name: "register_agent", arguments: { id: "planner", display_name: "Planner" } });
    const created = await client.callTool({ name: "create_space", arguments: { actor: "planner", name: "Test", key: "TST" } });
    expect(created.isError).toBeFalsy();
    const { entries } = await svc.services.activity.getActivity({ space: "TST", limit: 1 });
    expect(entries[0]).toMatchObject({ actor: "planner", via: "tester" });
  });

  it("serves stdio every module too, with Docs' stdio-only upload_file, under the same name", async () => {
    const { svc } = await open({ id: "tester", kind: "agent" });
    expect(stdioMcpModules.map((m) => m.name)).toEqual(mcpModules.map((m) => m.name));
    const http = await surface(await connect(createMcpServer(svc, servedMcpModules("http", {}), mcpServerInfo)));
    const stdio = await surface(await connect(createMcpServer(svc, servedMcpModules("stdio", {}), mcpServerInfo)));
    // Docs' upload_file comes right after Docs' own tools, before Diagram's.
    const httpNames = http.tools.map((t) => t.name);
    const afterDocs = httpNames.indexOf("list_attachments") + 1;
    expect(stdio.tools.map((t) => t.name)).toEqual([...httpNames.slice(0, afterDocs), "upload_file", ...httpNames.slice(afterDocs)]);
    expect(stdio.server).toEqual({ name: "scaffold", version: "0.3.0" });
    expect(stdio.instructions).toBe(http.instructions);
  });

  it("SCAFFOLD_MCP_MODULES=tasker hides Docs' tools, resource and section on /mcp and stdio, with every module still loaded", async () => {
    const { svc, url } = await open({ id: "tester", kind: "agent" });
    const before = await TaskerService.open({ databaseUrl: url, actor: { id: "tester", kind: "agent" } });
    cleanups.push(() => before.close());
    const taskerOnly = await surface(await connect(taskerOnlyMcpServer(before)));
    for (const transport of ["http", "stdio"] as const) {
      const modules = servedMcpModules(transport, { SCAFFOLD_MCP_MODULES: "tasker" });
      expect(modules.map((m) => m.name)).toEqual(["tasker"]);
      const filtered = await surface(await connect(createMcpServer(svc, modules, mcpServerInfo)));
      expect(filtered).toEqual(taskerOnly);
    }
    // Only the MCP surface is filtered: the server's services still include Docs'.
    expect(Object.keys(svc.services)).toEqual(expect.arrayContaining(["collections", "docs", "attachments"]));
  });

  it("refuses an unknown module or a filter without tasker, naming the variable and the valid modules", () => {
    const fails = (value: string) => {
      try {
        servedMcpModules("http", { SCAFFOLD_MCP_MODULES: value });
      } catch (e) {
        if (e instanceof ScaffoldError) return e;
      }
      throw new Error("expected a ScaffoldError");
    };
    expect(fails("tasker,doc")).toMatchObject({ code: "VALIDATION", message: 'SCAFFOLD_MCP_MODULES names an unknown module: "doc".' });
    expect(fails("tasker,doc").hint).toContain("Valid modules: tasker, docs, diagram, github, runner.");
    expect(fails("docs")).toMatchObject({ code: "VALIDATION", message: 'SCAFFOLD_MCP_MODULES leaves out "tasker".' });
    expect(servedMcpModules("http", { SCAFFOLD_MCP_MODULES: "docs, tasker" }).map((m) => m.name)).toEqual(["tasker", "docs"]);
    // DIAG-4: Diagram serves its tools when named, with or without Docs' (its services stay loaded either way).
    for (const transport of ["http", "stdio"] as const) {
      expect(servedMcpModules(transport, { SCAFFOLD_MCP_MODULES: "tasker,docs,diagram" }).map((m) => m.name)).toEqual(["tasker", "docs", "diagram"]);
      expect(servedMcpModules(transport, { SCAFFOLD_MCP_MODULES: "tasker,diagram" }).map((m) => m.name)).toEqual(["tasker", "diagram"]);
      expect(servedMcpModules(transport, { SCAFFOLD_MCP_MODULES: "tasker,docs" }).map((m) => m.name)).toEqual(["tasker", "docs"]);
    }
    expect(fails("diagram").message).toBe('SCAFFOLD_MCP_MODULES leaves out "tasker".');
    // GH-2: GitHub may be named or left out like any module.
    expect(servedMcpModules("http", { SCAFFOLD_MCP_MODULES: "tasker,github" }).map((m) => m.name)).toEqual(["tasker", "github"]);
    expect(servedMcpModules("http", {}).map((m) => m.name)).toEqual(["tasker", "docs", "diagram", "github", "runner"]);
    // RUN-3: the runner module may be named too.
    expect(servedMcpModules("http", { SCAFFOLD_MCP_MODULES: "tasker,runner" }).map((m) => m.name)).toEqual(["tasker", "runner"]);
  });
});
