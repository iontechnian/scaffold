import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { TaskerService } from "@scaffold/tasker-core";
import { createMcpServer as composeMcpServer, type McpModule } from "@scaffold/platform-mcp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMcpServer, taskerMcp } from "../src/server.js";
import { testDatabaseUrl } from "../../tasker-core/test/db.js";

let svc: TaskerService;
const clients: Client[] = [];

beforeEach(async () => {
  svc = await TaskerService.open({ databaseUrl: await testDatabaseUrl(), actor: { id: "admin", kind: "human" } });
});

afterEach(async () => {
  while (clients.length) await clients.pop()!.close();
  await svc.close();
});

/** A new server and client, as /mcp builds one per request (or a stdio client reconnects). */
async function connect(build: () => ReturnType<typeof createMcpServer> = () => createMcpServer(svc)) {
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  await (await build()).connect(serverSide);
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientSide);
  clients.push(client);
  return client;
}

const triage = {
  name: "triage_bug",
  title: "Triage a bug",
  description: "Reproduce, label and prioritise a bug.",
  arguments: [
    { name: "task", description: "Task ref", required: true },
    { name: "notes", description: "What you already know" },
  ],
  body: "Triage {{task}}. Notes: {{notes}}",
};

describe("custom prompts over MCP", () => {
  it("lists a defined prompt after the built-in ones, with its arguments, on the next server", async () => {
    const before = await connect();
    expect((await before.listPrompts()).prompts.map((p) => p.name)).toEqual(["plan_goal", "review_task"]);

    await svc.services.customPrompts.setPrompt(triage);
    // The server that was already built keeps its list; a new one (next HTTP request, stdio reconnect) shows the prompt.
    expect((await before.listPrompts()).prompts.map((p) => p.name)).toEqual(["plan_goal", "review_task"]);
    const client = await connect();
    const listed = (await client.listPrompts()).prompts;
    expect(listed.map((p) => p.name)).toEqual(["plan_goal", "review_task", "triage_bug"]);
    expect(listed[2]).toMatchObject({
      title: "Triage a bug",
      description: "Reproduce, label and prioritise a bug.",
      arguments: [
        { name: "task", description: "Task ref", required: true },
        { name: "notes", description: "What you already know", required: false },
      ],
    });
  });

  it("renders the body with the given values, and picks up an edited body on the next call", async () => {
    await svc.services.customPrompts.setPrompt(triage);
    const client = await connect();
    const text = async (args: Record<string, string>) => {
      const res = await client.getPrompt({ name: "triage_bug", arguments: args });
      return (res.messages[0]!.content as { text: string }).text;
    };
    expect(await text({ task: "WEB-3", notes: "crashes on save" })).toBe("Triage WEB-3. Notes: crashes on save");
    expect(await text({ task: "WEB-3" })).toBe("Triage WEB-3. Notes: ");
    await expect(client.getPrompt({ name: "triage_bug", arguments: {} })).rejects.toThrow(/task/);

    await svc.services.customPrompts.setPrompt({ ...triage, body: "Look at {{task}} first. {{notes}}" });
    expect(await text({ task: "WEB-3", notes: "-" })).toBe("Look at WEB-3 first. -");

    await svc.services.customPrompts.deletePrompt("triage_bug");
    await expect(client.getPrompt({ name: "triage_bug", arguments: { task: "WEB-3" } })).rejects.toThrow(/NOT_FOUND.*scaffold-admin prompt list/);
  });

  it("yields to a later module's prompt of the same name, logging the clash once per process", async () => {
    // A module listed after Tasker whose code defines a prompt named like a stored custom prompt.
    const later: McpModule<object> = {
      name: "later",
      instructions: "",
      tools: [],
      prompts: [({ server }) => server.registerPrompt("triage_bug", { description: "The module's own." }, () => ({ messages: [{ role: "user", content: { type: "text", text: "from the module" } }] }))],
    };
    await svc.services.customPrompts.setPrompt(triage);
    await svc.services.customPrompts.setPrompt({ name: "other_prompt", arguments: [], body: "Other." });
    const stderr = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      for (let i = 0; i < 2; i++) {
        const client = await connect(() => composeMcpServer(svc, [taskerMcp, later]));
        const listed = (await client.listPrompts()).prompts;
        expect(listed.map((p) => p.name)).toEqual(["plan_goal", "review_task", "triage_bug", "other_prompt"]);
        expect(listed[2]!.description).toBe("The module's own.");
        const res = await client.getPrompt({ name: "triage_bug", arguments: {} });
        expect((res.messages[0]!.content as { text: string }).text).toBe("from the module");
      }
      expect(stderr.mock.calls.filter(([m]) => String(m).includes('"triage_bug" not served'))).toHaveLength(1);
    } finally {
      stderr.mockRestore();
    }
  });
});
