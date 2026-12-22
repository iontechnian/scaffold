// TASKER-22: playbooks over MCP. get_playbook is open; set_playbook and reset_playbook are
// admin-only, so a member's connection gets the FORBIDDEN error with its hint. A space's review
// playbook reaches the review_task prompt.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { TaskerService } from "@scaffold/tasker-core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMcpServer } from "../src/server.js";
import { testDatabaseUrl } from "../../tasker-core/test/db.js";

let root: TaskerService;
const clients: Client[] = [];

beforeEach(async () => {
  root = await TaskerService.open({ databaseUrl: await testDatabaseUrl(), actor: { id: "elly", kind: "human" } });
  await root.services.spaces.createSpace({ name: "Website", key: "WEB" });
});

afterEach(async () => {
  while (clients.length) await clients.pop()!.close();
  await root.close();
});

async function connect(svc: TaskerService) {
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  await (await createMcpServer(svc)).connect(serverSide);
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientSide);
  clients.push(client);
  return client;
}

const as = async (actor: string, role: "admin" | "member") => connect((await root.authenticate((await root.services.tokens.createToken({ actor, role })).token))!);
const callTool = async (c: Client, name: string, args: Record<string, unknown>) => {
  const res = (await c.callTool({ name, arguments: args })) as { isError?: boolean; content: { text: string }[] };
  return { isError: !!res.isError, body: JSON.parse(res.content[0]!.text) };
};

describe("playbook tools", () => {
  it("lets an admin set a space's review playbook, which the review_task prompt then includes, and reset it", async () => {
    const admin = await as("carol", "admin");
    const set = await callTool(admin, "set_playbook", { name: "review", space: "WEB", body: "Check the screenshots in the evidence." });
    expect(set).toMatchObject({ isError: false, body: { source: "space", space: "WEB", updated_by: "carol" } });
    expect((await callTool(admin, "get_playbook", { name: "review", space: "WEB" })).body.body).toBe("Check the screenshots in the evidence.");

    const task = (await root.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Login page" }] })).created[0]!;
    const prompt = await admin.getPrompt({ name: "review_task", arguments: { task: task.ref } });
    expect((prompt.messages[0]!.content as { text: string }).text).toContain("Check the screenshots in the evidence.");

    expect((await callTool(admin, "reset_playbook", { name: "review", space: "WEB" })).body.source).toBe("builtin");
  });

  it("gives a member the FORBIDDEN error from set_playbook and reset_playbook, but lets it read", async () => {
    await root.services.playbooks.setPlaybook({ name: "review", space: "WEB", body: "Admin rules." });
    const member = await as("bob", "member");

    expect(await callTool(member, "get_playbook", { name: "review", space: "WEB" })).toMatchObject({ isError: false, body: { body: "Admin rules." } });
    for (const [tool, args] of [
      ["set_playbook", { name: "review", space: "WEB", body: "Member rules." }],
      ["reset_playbook", { name: "review", space: "WEB" }],
    ] as const) {
      const res = await callTool(member, tool, args);
      expect(res.isError).toBe(true);
      expect(res.body).toMatchObject({ error: "FORBIDDEN" });
      expect(res.body.hint).toContain("admin");
    }
    expect((await root.services.playbooks.getPlaybook("review", "WEB")).body).toBe("Admin rules.");
  });

  it("takes the name in any case and answers an unknown one with the valid names as the hint", async () => {
    const admin = await as("carol", "admin");
    expect(await callTool(admin, "get_playbook", { name: "Review", space: "WEB" })).toMatchObject({ isError: false, body: { name: "review" } });
    const unknown = await callTool(admin, "set_playbook", { name: "deploy", body: "x" });
    expect(unknown).toMatchObject({ isError: true, body: { error: "VALIDATION" } });
    expect(unknown.body.hint).toContain("plan, review");
  });

  // SCAFF-35: without `space` both tools act on the instance-wide override, so a misspelt `space`
  // must be refused rather than dropped.
  it("refuses an unknown argument from set_playbook and reset_playbook with a hint naming `space`, and changes nothing", async () => {
    await root.services.playbooks.setPlaybook({ name: "review", body: "Instance rules." });
    await root.services.playbooks.setPlaybook({ name: "review", space: "WEB", body: "Space rules." });
    const admin = await as("carol", "admin");

    for (const [tool, args] of [
      ["set_playbook", { name: "review", key: "WEB", body: "Overwritten." }],
      ["reset_playbook", { name: "review", key: "WEB" }],
    ] as const) {
      const res = await callTool(admin, tool, args);
      expect(res.isError).toBe(true);
      expect(res.body).toMatchObject({ error: "VALIDATION", message: expect.stringContaining('"key"') });
      expect(res.body.hint).toMatch(/\bspace\b/);
    }
    expect(await root.services.playbooks.getPlaybook("review")).toMatchObject({ source: "instance", body: "Instance rules." });
    expect(await root.services.playbooks.getPlaybook("review", "WEB")).toMatchObject({ source: "space", body: "Space rules." });
  });

  it("still sets and resets the instance-wide playbook when `space` is left out", async () => {
    const admin = await as("carol", "admin");
    expect(await callTool(admin, "set_playbook", { name: "plan", body: "Plan small." })).toMatchObject({ isError: false, body: { source: "instance" } });
    expect(await callTool(admin, "reset_playbook", { name: "plan" })).toMatchObject({ isError: false, body: { source: "builtin" } });
  });
});
