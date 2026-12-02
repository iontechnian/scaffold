import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ScaffoldError } from "@scaffold/platform-core";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { PREAMBLE, createMcpServer, read, serialize, type McpHandle, type McpModule } from "../src/index.js";

interface Fake {
  whoami: () => string;
}

/** A handle with one service; acting as a persona returns a handle whose service names it. */
function fakeHandle(id: string, seen: (string | null | undefined)[] = []): McpHandle<Fake> {
  return {
    services: { whoami: () => id },
    async actingAs(persona) {
      seen.push(persona);
      if (persona === "ghost") throw new ScaffoldError("NOT_FOUND", 'Agent "ghost" not found.', "Register it with register_agent.");
      return persona ? fakeHandle(`${persona} via ${id}`) : this;
    },
  };
}

const tool = (name: string) => (ctx: Parameters<McpModule<Fake>["tools"][number]>[0]) =>
  ctx.server.registerTool(name, { description: name, inputSchema: { actor: z.string().optional() }, annotations: read }, ctx.run(async (s) => ({ name, who: s.services.whoami(), none: null })));

const resource = (name: string) => (ctx: Parameters<McpModule<Fake>["tools"][number]>[0]) =>
  ctx.server.registerResource(name, `${name}://x`, {}, (uri) => ({ contents: [{ uri: uri.href, text: name }] }));

const prompt = (name: string) => (ctx: Parameters<McpModule<Fake>["tools"][number]>[0]) =>
  ctx.server.registerPrompt(name, { description: name }, () => ({ messages: [{ role: "user", content: { type: "text", text: name } }] }));

const alpha: McpModule<Fake> = { name: "alpha", instructions: "Alpha section.", tools: [tool("a_one"), tool("a_two")], resources: [resource("ares")], prompts: [prompt("a_prompt")] };
const beta: McpModule<Fake> = { name: "beta", instructions: "Beta section.\n\nSecond paragraph.", tools: [tool("b_one")], prompts: [prompt("b_prompt")] };

async function connect(handle: McpHandle<Fake>, modules: readonly McpModule<Fake>[]) {
  const server = createMcpServer(handle, modules, { name: "test-server", version: "9.9.9" });
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientSide);
  return client;
}

const text = (res: Awaited<ReturnType<Client["callTool"]>>) => JSON.parse((res.content as { text: string }[])[0]!.text);

describe("createMcpServer", () => {
  it("composes the preamble and each module's section, and lists tools, resources and prompts in module order", async () => {
    const client = await connect(fakeHandle("conn"), [alpha, beta]);
    expect(client.getServerVersion()).toEqual({ name: "test-server", version: "9.9.9" });
    expect(client.getInstructions()).toBe(`${PREAMBLE}\n\nAlpha section.\n\nBeta section.\n\nSecond paragraph.`);
    expect((await client.listTools()).tools.map((t) => t.name)).toEqual(["a_one", "a_two", "b_one"]);
    expect((await client.listResources()).resources.map((r) => r.name)).toEqual(["ares"]);
    expect((await client.listPrompts()).prompts.map((p) => p.name)).toEqual(["a_prompt", "b_prompt"]);
  });

  it("runs a tool as the connection, or as the persona in `actor`, and drops nulls", async () => {
    const seen: (string | null | undefined)[] = [];
    const client = await connect(fakeHandle("conn", seen), [alpha]);
    expect(text(await client.callTool({ name: "a_one", arguments: {} }))).toEqual({ name: "a_one", who: "conn" });
    expect(text(await client.callTool({ name: "a_two", arguments: { actor: "planner" } }))).toEqual({ name: "a_two", who: "planner via conn" });
    expect(seen).toEqual([undefined, "planner"]);
  });

  it("maps a ScaffoldError to its code, message and hint, and anything else to INTERNAL", async () => {
    const client = await connect(fakeHandle("conn"), [alpha]);
    const res = await client.callTool({ name: "a_one", arguments: { actor: "ghost" } });
    expect(res.isError).toBe(true);
    expect(text(res)).toEqual({ error: "NOT_FOUND", message: 'Agent "ghost" not found.', hint: "Register it with register_agent." });

    const broken: McpModule<Fake> = {
      name: "broken",
      instructions: "",
      tools: [(ctx) => ctx.server.registerTool("boom", { inputSchema: {} }, ctx.run(async () => { throw new Error("kaput"); }))],
    };
    const res2 = await (await connect(fakeHandle("conn"), [broken])).callTool({ name: "boom", arguments: {} });
    expect(res2.isError).toBe(true);
    expect(text(res2)).toEqual({ error: "INTERNAL", message: "kaput" });
  });

  it("refuses two modules registering the same tool name", () => {
    const clash: McpModule<Fake> = { name: "clash", instructions: "", tools: [tool("a_one")] };
    expect(() => createMcpServer(fakeHandle("conn"), [alpha, clash])).toThrow(/a_one/);
  });

  it("serialize drops nulls", () => {
    expect(serialize({ a: 1, b: null, c: [null, 2] })).toBe('{"a":1,"c":[null,2]}');
  });
});
