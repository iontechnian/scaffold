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

describe("saved views over MCP", () => {
  it("query_tasks with a view that stores a folder returns only that folder's tasks", async () => {
    await svc.createSpace({ name: "Website", key: "WEB", lists: ["General"] });
    await svc.services.folders.createFolder({ space: "WEB", name: "Releases" });
    await svc.services.lists.createList({ space: "WEB", name: "v1.0", folder: "Releases" });
    await svc.createTasks({ space: "WEB", list: "v1.0", tasks: [{ title: "Ship one" }] });
    await svc.createTasks({ space: "WEB", list: "General", tasks: [{ title: "Elsewhere" }] });
    await svc.createView({ name: "Releases", space: "WEB", filters: { folder: "Releases" } });

    const out = await call("query_tasks", { view: "WEB/Releases" });
    expect(out.tasks.map((t: { title: string }) => t.title)).toEqual(["Ship one"]);
  });
});
