// RUN-3: the runner module's MCP part, named like its core module. RUN-4: its read-only list_runs
// tool (a task's runs, with stages and decisions) and its section of the instructions.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Scaffold, withNeeds } from "@scaffold/platform-core";
import { createMcpServer } from "@scaffold/platform-mcp";
import { runnerModule } from "@scaffold/runner-core";
import { TaskerSubjectActivity, taskerModule } from "@scaffold/tasker-core";
import { taskerMcp } from "@scaffold/tasker-mcp";
import { afterEach, describe, expect, it } from "vitest";
import { RUNNER_INSTRUCTIONS, runnerMcp } from "../src/index.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

describe("runnerMcp", () => {
  it("is named runner and lists list_runs, read-only, after Tasker's tools, with its section", async () => {
    expect(runnerMcp).toMatchObject({ name: runnerModule.name, instructions: RUNNER_INSTRUCTIONS });
    const db = await freshDatabase();
    cleanups.push(db.drop);
    const modules = [taskerModule, withNeeds(runnerModule, { subjectActivity: new TaskerSubjectActivity() })] as const;
    const svc = await Scaffold.open({ modules, databaseUrl: db.url, actor: { id: "alice", kind: "human", display_name: "Alice" } });
    cleanups.push(() => svc.close());
    await svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
    await svc.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Login" }, { title: "Signup" }] });
    const bot = (await svc.authenticate((await svc.services.tokens.createToken({ actor: "sandbox-bot", kind: "agent", role: "member" })).token))!;
    await bot.services.runners.register({ name: "sandbox-1", version: "1" });
    await svc.services.runnerSpaces.assign("sandbox-1", "WEB");
    const run = await bot.services.runs.open("sandbox-1", { task: "WEB-1" });
    await bot.services.runStages.start(run.id, { stage: "build", session_id: "s-1" });

    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
    await (await createMcpServer(await svc.as({ id: "dev", kind: "agent" }), [taskerMcp, runnerMcp])).connect(serverSide);
    const c = new Client({ name: "test", version: "0.0.0" });
    await c.connect(clientSide);
    cleanups.push(() => c.close());

    const tools = (await c.listTools()).tools;
    expect(tools.at(-1)).toMatchObject({ name: "list_runs", annotations: { readOnlyHint: true } });
    expect(c.getInstructions()).toContain(RUNNER_INSTRUCTIONS);
    const call = async (args: Record<string, unknown>) => {
      const res = await c.callTool({ name: "list_runs", arguments: args });
      return { isError: !!res.isError, data: JSON.parse((res.content as { text: string }[])[0]!.text) };
    };
    const listed = await call({ task: "WEB-1" });
    expect(listed.isError).toBe(false);
    expect(listed.data).toMatchObject([{ id: run.id, attempt: 1, status: "active", runner: { name: "sandbox-1" }, stages: [{ stage: "build", status: "running", session_id: "s-1" }] }]);
    expect((await call({ task: "WEB-2" })).data).toEqual([]);
    const missing = await call({ task: "WEB-9" });
    expect(missing).toMatchObject({ isError: true, data: { error: "NOT_FOUND" } });
  });
});
