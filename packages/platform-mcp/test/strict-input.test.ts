// SCAFF-23: a tool registered with strictInput and run's `strict` option refuses an unknown argument
// with VALIDATION (hint: the accepted ones) before its handler runs; a plain shape still drops it.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createRun, strictInput, write, type McpHandle } from "../src/index.js";

const handle: McpHandle<object> = { services: {}, async actingAs() { return handle; } };
const shape = { task: z.string().optional(), actor: z.string().optional() };

async function connect() {
  const calls: unknown[] = [];
  const server = new McpServer({ name: "test", version: "0.0.0" });
  const run = createRun(handle);
  server.registerTool("strict", { inputSchema: strictInput(shape), annotations: write }, run(async (_s, a) => (calls.push(a), { ok: true }), { strict: shape }));
  server.registerTool("loose", { inputSchema: shape, annotations: write }, run(async (_s, a) => (calls.push(a), { ok: true })));
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientSide);
  const call = async (name: string, args: Record<string, unknown>) => {
    const res = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: { text: string }[] };
    return { isError: !!res.isError, body: JSON.parse(res.content[0]!.text) };
  };
  return { client, calls, call };
}

describe("strictInput", () => {
  it("refuses unknown arguments with VALIDATION and the accepted ones in the hint, without running the handler", async () => {
    const { client, calls, call } = await connect();
    const res = await call("strict", { ref: "X-1", lease: 5 });
    expect(res.isError).toBe(true);
    expect(res.body).toMatchObject({ error: "VALIDATION", message: expect.stringContaining('"ref", "lease"') });
    expect(res.body.hint).toContain("task, actor");
    expect(calls).toEqual([]);
    await client.close();
  });

  it("passes known arguments through as before, with actor resolved and removed", async () => {
    const { client, calls, call } = await connect();
    expect(await call("strict", { task: "X-1", actor: "planner" })).toEqual({ isError: false, body: { ok: true } });
    expect(await call("strict", {})).toEqual({ isError: false, body: { ok: true } });
    expect(calls).toEqual([{ task: "X-1" }, {}]);
    await client.close();
  });

  it("leaves a tool registered with a plain shape dropping unknown arguments", async () => {
    const { client, calls, call } = await connect();
    expect(await call("loose", { ref: "X-1" })).toEqual({ isError: false, body: { ok: true } });
    expect(calls).toEqual([{}]);
    await client.close();
  });

  it("lists the same JSON schema properties as the raw shape", async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    const props = (name: string) => Object.keys(tools.find((t) => t.name === name)!.inputSchema.properties ?? {});
    expect(props("strict")).toEqual(["task", "actor"]);
    expect(props("loose")).toEqual(props("strict"));
    await client.close();
  });
});
