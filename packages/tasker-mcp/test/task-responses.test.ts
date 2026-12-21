import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { TaskerService } from "@scaffold/tasker-core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMcpServer } from "../src/server.js";
import { testDatabaseUrl } from "../../tasker-core/test/db.js";

let svc: TaskerService;
let client: Client;

beforeEach(async () => {
  svc = await TaskerService.open({ databaseUrl: await testDatabaseUrl(), actor: { id: "tester", kind: "agent" } });
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  await (await createMcpServer(svc)).connect(serverSide);
  client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientSide);
  await svc.createSpace({ name: "Website", key: "WEB" });
});

afterEach(async () => {
  await client.close();
  await svc.close();
});

const call = async (name: string, args: Record<string, unknown>) => {
  const res = await client.callTool({ name, arguments: args });
  const data = JSON.parse((res.content as { text: string }[])[0]!.text);
  if (res.isError) throw new Error(JSON.stringify(data));
  return data;
};

describe("compact responses over MCP", () => {
  it("create_tasks and update_task answer compactly by default (nulls dropped)", async () => {
    const { created } = await call("create_tasks", { space: "WEB", tasks: [{ title: "Epic", subtasks: [{ title: "Leaf" }] }] });
    expect(created).toEqual([
      { ref: "WEB-1", id: expect.any(String), title: "Epic", status: "To Do", status_category: "todo", assignees: [], updated_at: expect.any(String), version: 1 },
      { ref: "WEB-2", id: expect.any(String), title: "Leaf", status: "To Do", status_category: "todo", assignees: [], parent_ref: "WEB-1", updated_at: expect.any(String), version: 1 },
    ]);
    const updated = await call("update_task", { task: "WEB-1", status: "in_progress", add_assignees: ["me"], comment: "Started" });
    expect(Object.keys(updated).sort()).toEqual(["assignees", "id", "ref", "status", "status_category", "title", "updated_at", "version"]);
    expect(updated).toMatchObject({ status: "In Progress", assignees: ["tester"], version: 2 });
  });

  it('detail: "full" returns what the tools returned before', async () => {
    const { created } = await call("create_tasks", { space: "WEB", tasks: [{ title: "A" }], detail: "full" });
    expect(created[0]).toHaveProperty("subtasks_total", 0);
    const full = await call("update_task", { task: "WEB-1", comment: "Note", detail: "full" });
    expect(full.comments.map((c: { body: string }) => c.body)).toEqual(["Note"]);
    expect(full).toEqual(await call("get_task", { task: "WEB-1" }));
  });

  it("get_task trims comments and activity on request, and rejects a bad comments value with a hint", async () => {
    await call("create_tasks", { space: "WEB", tasks: [{ title: "A" }] });
    for (const body of ["one", "two", "three"]) await call("add_comment", { task: "WEB-1", body });
    const t = await call("get_task", { task: "WEB-1", comments: "last:1", activity: false });
    expect(t.comments.map((c: { body: string }) => c.body)).toEqual(["three"]);
    expect(t.recent_activity).toEqual([]);
    expect((await call("get_task", { task: "WEB-1", comments: "none" })).comments).toEqual([]);
    const bad = await client.callTool({ name: "get_task", arguments: { task: "WEB-1", comments: "some" } });
    expect(bad.isError).toBe(true);
    expect(JSON.stringify(bad.content)).toContain("last:N");
  });

  it("claim_task, release_task and set_dependency answer compactly by default; claim_task keeps the description", async () => {
    await call("create_tasks", { space: "WEB", tasks: [{ title: "A", description: "Do A." }, { title: "B" }] });
    await call("add_comment", { task: "WEB-1", body: "Earlier note" });
    const { claimed } = await call("claim_task", { task: "WEB-1" });
    expect(claimed).toEqual({
      ref: "WEB-1", id: expect.any(String), title: "A", status: "In Progress", status_category: "in_progress",
      assignees: ["tester"], updated_at: expect.any(String), version: 2, description: "Do A.",
    });
    const released = await call("release_task", { task: "WEB-1", status: "review" });
    expect(Object.keys(released).sort()).toEqual(["assignees", "id", "ref", "status", "status_category", "title", "updated_at", "version"]);
    expect(released.status_category).toBe("review");
    const dep = await call("set_dependency", { task: "WEB-2", depends_on: "WEB-1" });
    expect(Object.keys(dep).sort()).toEqual(["assignees", "id", "ref", "status", "status_category", "title", "updated_at", "version"]);
    expect(dep.ref).toBe("WEB-2");
  });

  it('claim_task, release_task and set_dependency with detail: "full" return the whole task', async () => {
    await call("create_tasks", { space: "WEB", tasks: [{ title: "A" }, { title: "B" }] });
    await call("add_comment", { task: "WEB-1", body: "Earlier note" });
    const { claimed } = await call("claim_task", { task: "WEB-1", detail: "full" });
    expect(claimed.comments.map((c: { body: string }) => c.body)).toEqual(["Earlier note"]);
    expect(claimed.recent_activity.length).toBeGreaterThan(0);
    expect(await call("release_task", { task: "WEB-1", detail: "full" })).toEqual(await call("get_task", { task: "WEB-1" }));
    const dep = await call("set_dependency", { task: "WEB-2", depends_on: "WEB-1", detail: "full" });
    expect(dep.depends_on.map((d: { ref: string }) => d.ref)).toEqual(["WEB-1"]);
  });

  it("rejects an unknown detail value", async () => {
    for (const name of ["update_task", "claim_task", "release_task"]) {
      const bad = await client.callTool({ name, arguments: { task: "WEB-1", detail: "tiny" } });
      expect(bad.isError).toBe(true);
    }
  });
});
