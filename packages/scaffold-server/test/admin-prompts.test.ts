// TASKER-21: `scaffold-admin prompt ...`, and the prompt it creates as MCP clients see it.
import { execFile, spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { TaskerService } from "@scaffold/tasker-core";
import { afterEach, describe, expect, it } from "vitest";
import { mergePromptArgs, parsePromptArg, runPromptCommand } from "../src/admin-prompts.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

describe("parsePromptArg", () => {
  it("reads name[:description][:required|:optional], leaving out what isn't given", () => {
    expect(parsePromptArg("task")).toEqual({ name: "task" });
    expect(parsePromptArg("task:required")).toEqual({ name: "task", required: true });
    expect(parsePromptArg("task:Task ref:required")).toEqual({ name: "task", description: "Task ref", required: true });
    expect(parsePromptArg("notes:Context: logs, steps:optional")).toEqual({ name: "notes", description: "Context: logs, steps", required: false });
    expect(parsePromptArg("notes:What you know")).toEqual({ name: "notes", description: "What you know" });
    expect(() => parsePromptArg(":x")).toThrow(/no name/);
  });

  it("takes only an exact lowercase last segment as the flag", () => {
    expect(parsePromptArg("task:Required")).toEqual({ name: "task", description: "Required" });
    expect(parsePromptArg("mode:Fast or slow:Optional")).toEqual({ name: "mode", description: "Fast or slow:Optional" });
    expect(parsePromptArg("task:Task ref: required")).toEqual({ name: "task", description: "Task ref", required: true });
  });
});

describe("mergePromptArgs", () => {
  it("keeps an existing argument's description and flag when the --arg leaves them out", () => {
    const existing = [{ name: "task", description: "Task ref", required: true }, { name: "notes", description: "Notes", required: false }];
    expect(mergePromptArgs([{ name: "task" }, { name: "extra" }], existing)).toEqual([
      { name: "task", description: "Task ref", required: true },
      { name: "extra", description: null, required: false },
    ]);
    expect(mergePromptArgs([{ name: "task", description: "The task", required: false }], existing)).toEqual([{ name: "task", description: "The task", required: false }]);
    expect(mergePromptArgs([{ name: "task" }])).toEqual([{ name: "task", description: null, required: false }]);
  });
});

describe("runPromptCommand", () => {
  it("sets, shows, lists and deletes, keeping the title and description when the flags are left out", async () => {
    const db = await freshDatabase();
    cleanups.push(db.drop);
    const svc = await TaskerService.open({ databaseUrl: db.url, actor: { id: "admin", kind: "human" } });
    cleanups.push(() => svc.close());
    const lines: string[] = [];
    const run = (cmd: string, name?: string, opts: Partial<Parameters<typeof runPromptCommand>[3]> = {}) =>
      runPromptCommand(svc, cmd, name, { readBody: async () => "", ...opts }, (l) => lines.push(l));

    expect(await run("set", "triage_bug", { title: "Triage", arg: ["task:Task ref:required"], readBody: async () => "Triage {{task}}.\n" })).toBe(true);
    expect(lines.pop()).toMatch(/^Created the prompt triage_bug\(task\)/);
    // Re-passing the argument by name alone keeps its description and required flag.
    await run("set", "triage_bug", { arg: ["task"], readBody: async () => "Triage {{task}} now." });
    expect(lines.pop()).toMatch(/^Updated/);
    const updated = await svc.services.customPrompts.getPrompt("triage_bug");
    expect(updated.title).toBe("Triage");
    expect(updated.arguments).toEqual([{ name: "task", description: "Task ref", required: true }]);

    await run("show", "triage_bug");
    expect(lines.join("\n")).toContain("  task (required): Task ref\n\nTriage {{task}} now.");
    lines.length = 0;
    await run("list");
    expect(lines).toEqual([expect.stringMatching(/^triage_bug\(task\)  Triage  \[admin, /)]);
    await run("delete", "triage_bug");
    expect(await svc.services.customPrompts.listPrompts()).toEqual([]);
    expect(await run("rename", "x")).toBe(false);
  });
});

/** A free loopback port. */
const freePort = () =>
  new Promise<number>((done) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => done(port));
    });
  });

describe("the built CLI and HTTP server", () => {
  // Needs the built dist (npm run build). Both processes share one Postgres schema.
  it("scaffold-admin prompt set creates a prompt /mcp lists and renders on the next request", async () => {
    const dir = mkdtempSync(join(tmpdir(), "scaffold-prompts-"));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const db = await freshDatabase();
    cleanups.push(db.drop);
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^(SCAFFOLD_|TASKER_)/.test(k)) env[k] = v;
    const port = await freePort();
    Object.assign(env, { SCAFFOLD_DATABASE_URL: db.url, SCAFFOLD_DATA_DIR: dir, SCAFFOLD_MCP_MODULES: "tasker", SCAFFOLD_HOST: "127.0.0.1", SCAFFOLD_PORT: String(port), SCAFFOLD_AUTH: "none" });
    const admin = (...args: string[]) => promisify(execFile)(process.execPath, [fileURLToPath(new URL("../dist/admin.js", import.meta.url)), ...args], { env });
    const server = spawn(process.execPath, [fileURLToPath(new URL("../dist/index.js", import.meta.url))], { env, stdio: "ignore" });
    cleanups.push(() => new Promise<void>((done) => (server.exitCode !== null || server.signalCode !== null ? done() : (server.once("exit", () => done()), server.kill()))));
    const base = `http://127.0.0.1:${port}`;
    for (let i = 0; !(await fetch(`${base}/healthz`).then((r) => r.ok, () => false)); i++) {
      if (i > 200) throw new Error("the server didn't become healthy");
      await new Promise((r) => setTimeout(r, 100));
    }
    const client = new Client({ name: "test", version: "0.0.0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`)));
    cleanups.push(() => client.close());

    expect((await client.listPrompts()).prompts.map((p) => p.name)).toEqual(["plan_goal", "review_task"]);
    writeFileSync(join(dir, "triage.md"), "Triage {{task}}: reproduce it, label it, set a priority.\n");
    const { stdout } = await admin("prompt", "set", "triage_bug", "--file", join(dir, "triage.md"), "--arg", "task:Task ref:required");
    expect(stdout).toMatch(/Created the prompt triage_bug\(task\)/);
    await expect(admin("prompt", "set", "plan_goal", "--file", join(dir, "triage.md"), "--arg", "task")).rejects.toMatchObject({ stderr: expect.stringMatching(/built-in prompt[\s\S]*playbook/) });
    writeFileSync(join(dir, "bad.md"), "Triage {{task}} for {{owner}}.");
    await expect(admin("prompt", "set", "bad_one", "--file", join(dir, "bad.md"), "--arg", "task")).rejects.toMatchObject({ stderr: expect.stringContaining("--arg owner") });

    // /mcp builds a server per request, so the same client sees the new prompt without reconnecting.
    const listed = (await client.listPrompts()).prompts;
    expect(listed.map((p) => p.name)).toEqual(["plan_goal", "review_task", "triage_bug"]);
    expect(listed[2]!.arguments).toEqual([{ name: "task", description: "Task ref", required: true }]);
    const res = await client.getPrompt({ name: "triage_bug", arguments: { task: "WEB-7" } });
    expect((res.messages[0]!.content as { text: string }).text).toBe("Triage WEB-7: reproduce it, label it, set a priority.");
  }, 30_000);
});
