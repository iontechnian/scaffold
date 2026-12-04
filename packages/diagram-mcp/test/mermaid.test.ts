// DIAG-5: an agent brings a Mermaid flowchart in with create_diagram and gets one out with get_diagram.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { diagramDocKinds, diagramModule } from "@scaffold/diagram-core";
import { DocsContentPort, docsModule } from "@scaffold/docs-core";
import { Scaffold, withNeeds } from "@scaffold/platform-core";
import { createMcpServer } from "@scaffold/platform-mcp";
import { taskerModule } from "@scaffold/tasker-core";
import { taskerMcp } from "@scaffold/tasker-mcp";
import { afterEach, describe, expect, it } from "vitest";
import { diagramMcp } from "../src/index.js";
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

describe("Mermaid over MCP", () => {
  it("imports a flowchart and exports it as plain text", async () => {
    const { call, text } = await connect();
    const created = await call("create_diagram", { collection: "arch", title: "Overview", mermaid: "graph LR\n  web[Web app] -->|HTTP /api| api[API]\n  api --> db[(Database)]" });
    expect(created).toMatchObject({ isError: false, data: { uri: "doc://arch/overview", version: 1 } });
    const out = await text("get_diagram", { doc: "arch/overview", format: "mermaid" });
    expect(out.isError).toBe(false);
    expect(out.text).toBe(`flowchart TD
  %% Overview (doc://arch/overview), version 1
  web["Web app"]
  api["API"]
  db[("Database")]
  web -->|"HTTP /api"| api
  api --> db`);
  });

  it("names the line it can't read", async () => {
    const { call } = await connect();
    const bad = await call("create_diagram", { collection: "arch", title: "Overview", mermaid: "flowchart TD\n  a --> b\n  classDef hot fill:#f00" });
    expect(bad).toMatchObject({ isError: true, data: { error: "VALIDATION", message: expect.stringMatching(/^Mermaid line 3 /), hint: expect.stringContaining("Remove") } });
  });
});
