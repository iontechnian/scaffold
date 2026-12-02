// PLAT-7: the server composes modules (src/modules.ts). Opening it must give every module's
// services, links across modules, and an /mcp server that still serves, unchanged, everything the
// server served before (tasker-mcp's `createMcpServer`, Tasker alone), with Docs' tools and
// instructions section after Tasker's (DOCS-1).
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ActorInput } from "@scaffold/platform-core";
import { createMcpServer } from "@scaffold/platform-mcp";
import { DOCS_INSTRUCTIONS } from "@scaffold/docs-mcp";
import { TaskerService } from "@scaffold/tasker-core";
import { createMcpServer as taskerOnlyMcpServer } from "@scaffold/tasker-mcp";
import { afterEach, describe, expect, it } from "vitest";
import { coreModules, mcpModules, mcpServerInfo, openServer, serverModules } from "../src/modules.js";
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

async function connect(server: McpServer) {
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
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
    expect(serverModules.map((m) => [m.core.name, m.mcp.name])).toEqual([
      ["tasker", "tasker"],
      ["docs", "docs"],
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

  it("serves Tasker's /mcp surface unchanged, followed by Docs' tools, resource and instructions", async () => {
    const { svc, url } = await open({ id: "tester", kind: "agent" });
    const before = await TaskerService.open({ databaseUrl: url, actor: { id: "tester", kind: "agent" } });
    cleanups.push(() => before.close());

    const composed = await surface(await connect(createMcpServer(svc, mcpModules, mcpServerInfo)));
    const taskerOnly = await surface(await connect(taskerOnlyMcpServer(before)));
    const docsTools = ["list_docs", "get_doc", "create_doc", "update_doc", "search_docs", "create_collection", "create_asset", "request_upload", "attach", "detach"];
    expect(composed.tools.map((t) => t.name)).toEqual([...taskerOnly.tools.map((t) => t.name), ...docsTools]);
    expect(composed.templates.map((t) => t.uriTemplate)).toEqual([...taskerOnly.templates.map((t) => t.uriTemplate), "doc://{collection}/{slug}"]);
    expect({
      ...composed,
      tools: composed.tools.slice(0, -docsTools.length),
      templates: composed.templates.slice(0, -1),
      instructions: taskerOnly.instructions,
    }).toEqual(taskerOnly);
    expect(composed.instructions).toBe(`${taskerOnly.instructions}\n\n${DOCS_INSTRUCTIONS}`);
    expect(composed.server).toEqual({ name: "scaffold-tasker", version: "0.2.0" });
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
});
