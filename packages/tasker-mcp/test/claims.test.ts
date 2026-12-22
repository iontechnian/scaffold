// SCAFF-23: claim_task refuses an unknown argument instead of dropping it, since claim_task with no
// `task` claims the best ready task: `{ ref: "WEB-1" }` used to claim whatever was ready instead.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { TaskerService } from "@scaffold/tasker-core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMcpServer } from "../src/server.js";
import { testDatabaseUrl } from "../../tasker-core/test/db.js";

let svc: TaskerService;
let client: Client;

beforeEach(async () => {
  svc = await TaskerService.open({ databaseUrl: await testDatabaseUrl(), actor: { id: "elly", kind: "human" } });
  await svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
  await svc.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Ready one", priority: "urgent" }, { title: "Wanted" }] });
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  await (await createMcpServer(svc)).connect(serverSide);
  client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientSide);
});

afterEach(async () => {
  await client.close();
  await svc.close();
});

const call = async (name: string, args: Record<string, unknown>) => {
  const res = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: { text: string }[] };
  return { isError: !!res.isError, body: JSON.parse(res.content[0]!.text) };
};

describe("claim_task", () => {
  it("refuses an unknown argument with a hint naming `task`, and claims nothing", async () => {
    const res = await call("claim_task", { ref: "WEB-2" });
    expect(res.isError).toBe(true);
    expect(res.body).toMatchObject({ error: "VALIDATION", message: expect.stringContaining('"ref"') });
    expect(res.body.hint).toMatch(/\btask\b/);
    expect(res.body.hint).toContain("actor");
    const { tasks } = await svc.services.tasks.queryTasks({ space: "WEB" }) as { tasks: { status_category: string }[] };
    expect(tasks.map((t) => t.status_category)).toEqual(["todo", "todo"]);
  });

  it("still claims with its own arguments, and the best ready task with none", async () => {
    expect((await call("claim_task", { task: "WEB-2", lease_minutes: 5 })).body.claimed).toMatchObject({ ref: "WEB-2" });
    expect((await call("claim_task", {})).body.claimed).toMatchObject({ ref: "WEB-1" });
  });

  it("leaves other tools dropping unknown arguments as before", async () => {
    const res = await call("query_tasks", { space: "WEB", bogus: true });
    expect(res.isError).toBe(false);
  });
});
