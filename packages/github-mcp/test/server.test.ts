// GH-2: GitHub's MCP module composed after Tasker's, as the server composes it. No tools and an
// empty section yet (GH-6 adds them), so the composed surface is Tasker's alone.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { githubModule } from "@scaffold/github-core";
import { Scaffold } from "@scaffold/platform-core";
import { createMcpServer } from "@scaffold/platform-mcp";
import { taskerModule } from "@scaffold/tasker-core";
import { taskerMcp } from "@scaffold/tasker-mcp";
import { afterEach, describe, expect, it } from "vitest";
import { GITHUB_INSTRUCTIONS, githubMcp } from "../src/index.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function surface(modules: Parameters<typeof createMcpServer>[1]) {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const svc = await Scaffold.open({ modules: [taskerModule, githubModule] as const, databaseUrl: db.url, actor: { id: "tester", kind: "agent" } });
  cleanups.push(() => svc.close());
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  await (await createMcpServer(svc, modules)).connect(serverSide);
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientSide);
  cleanups.push(() => client.close());
  return { instructions: client.getInstructions(), tools: (await client.listTools()).tools.map((t) => t.name) };
}

describe("githubMcp", () => {
  it("is named like its core module and adds no tools or instructions yet", async () => {
    expect(githubMcp.name).toBe(githubModule.name);
    expect(GITHUB_INSTRUCTIONS).toBe("");
    expect(await surface([taskerMcp, githubMcp])).toEqual(await surface([taskerMcp]));
  });
});
