// DOCS-1: Docs' MCP module composed after Tasker's, as the server's /mcp composes it.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { docsModule } from "@scaffold/docs-core";
import { Scaffold } from "@scaffold/platform-core";
import { createMcpServer } from "@scaffold/platform-mcp";
import { taskerModule } from "@scaffold/tasker-core";
import { taskerMcp } from "@scaffold/tasker-mcp";
import { afterEach, describe, expect, it } from "vitest";
import { DOCS_INSTRUCTIONS, docsMcp } from "../src/index.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function connect() {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const svc = await Scaffold.open({ modules: [taskerModule, docsModule] as const, databaseUrl: db.url, actor: { id: "tester", kind: "agent" } });
  cleanups.push(() => svc.close());
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  await createMcpServer(svc, [taskerMcp, docsMcp]).connect(serverSide);
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientSide);
  cleanups.push(() => client.close());
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const res = await client.callTool({ name, arguments: args });
    return { isError: !!res.isError, data: JSON.parse((res.content as { text: string }[])[0]!.text) };
  };
  return { svc, client, call };
}

describe("docs over MCP", () => {
  it("lists Docs' tools after Tasker's, and its instructions section last", async () => {
    const { client } = await connect();
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names.slice(-2)).toEqual(["list_docs", "create_collection"]);
    expect(client.getInstructions()!.endsWith(DOCS_INSTRUCTIONS)).toBe(true);
  });

  it("creates collections and lists them, attributed to personas", async () => {
    const { call, svc } = await connect();
    await call("create_space", { name: "Website", key: "WEB" });
    await call("register_agent", { id: "writer", display_name: "Writer" });
    const created = await call("create_collection", { actor: "writer", key: "arch", name: "Architecture", description: "System overviews.", space: "WEB" });
    expect(created).toMatchObject({ isError: false, data: { key: "arch", uri: "doc://arch/", space: "space://WEB", created_by: "writer" } });

    const listed = await call("list_docs");
    expect(listed.data.collections).toEqual([created.data]);

    const dup = await call("create_collection", { key: "arch", name: "Again" });
    expect(dup).toMatchObject({ isError: true, data: { error: "CONFLICT" } });
    expect(dup.data.hint).toBeTruthy();

    const { entries } = await svc.services.activity.getActivity({ subject: "doc://arch/" });
    expect(entries.map((e) => [e.actor, e.via, e.action])).toEqual([["writer", "tester", "collection_created"]]);
  });
});
