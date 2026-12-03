import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ScaffoldError } from "@scaffold/platform-core";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { PREAMBLE, composeInstructions, createMcpServer, read, serialize, type McpHandle, type McpModule } from "../src/index.js";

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

// The preamble assumes Tasker is loaded (D23), so every server here includes a module named "tasker".
const alpha: McpModule<Fake> = { name: "tasker", instructions: "Alpha section.", tools: [tool("a_one"), tool("a_two")], resources: [resource("ares")], prompts: [prompt("a_prompt")] };
const beta: McpModule<Fake> = { name: "beta", instructions: "Beta section.\n\nSecond paragraph.", tools: [tool("b_one")], prompts: [prompt("b_prompt")] };

async function connect(handle: McpHandle<Fake>, modules: readonly McpModule<Fake>[]) {
  const server = await createMcpServer(handle, modules, { name: "test-server", version: "9.9.9" });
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
    const res2 = await (await connect(fakeHandle("conn"), [alpha, broken])).callTool({ name: "boom", arguments: {} });
    expect(res2.isError).toBe(true);
    expect(text(res2)).toEqual({ error: "INTERNAL", message: "kaput" });
  });

  it("awaits async registrations in order, so they keep their place in the list", async () => {
    const later = (name: string) => async (ctx: Parameters<McpModule<Fake>["tools"][number]>[0]) => {
      await new Promise((r) => setTimeout(r, 5));
      prompt(name)(ctx);
    };
    const slow: McpModule<Fake> = { name: "tasker", instructions: "", tools: [tool("a_one")], prompts: [later("first"), prompt("second"), later("third")] };
    const client = await connect(fakeHandle("conn"), [slow, beta]);
    expect((await client.listPrompts()).prompts.map((p) => p.name)).toEqual(["first", "second", "third", "b_prompt"]);
  });

  it("refuses two modules registering the same tool name", async () => {
    const clash: McpModule<Fake> = { name: "clash", instructions: "", tools: [tool("a_one")] };
    await expect(createMcpServer(fakeHandle("conn"), [alpha, clash])).rejects.toThrow(/a_one/);
  });

  it("refuses a module name given twice", async () => {
    const again: McpModule<Fake> = { name: "beta", instructions: "", tools: [tool("c_one")] };
    await expect(createMcpServer(fakeHandle("conn"), [alpha, beta, again])).rejects.toThrow(expect.objectContaining({ code: "CONFLICT", message: 'MCP module "beta" is given twice.' }));
  });

  it("refuses a module list without the tasker module, whose tools the preamble names", async () => {
    await expect(createMcpServer(fakeHandle("conn"), [beta])).rejects.toThrow(expect.objectContaining({ code: "VALIDATION", hint: expect.stringContaining("taskerMcp") }));
    await expect(createMcpServer(fakeHandle("conn"), [])).rejects.toThrow(/No "tasker" MCP module/);
  });

  it("leaves empty and whitespace-only sections out of the instructions", () => {
    const blank = (instructions: string) => ({ instructions });
    expect(composeInstructions([blank("One."), blank(""), blank("  \n\n "), blank("Two.")])).toBe(`${PREAMBLE}\n\nOne.\n\nTwo.`);
  });

  it("serialize drops nulls", () => {
    expect(serialize({ a: 1, b: null, c: [null, 2] })).toBe('{"a":1,"c":[null,2]}');
  });
});
