// RUN-3: `scaffold-admin runner list|show|assign|unassign` (and RUN-15's `remove`) (docs/suite/runner.md §4), through
// runRunnerCommand and through the built CLI on a shared database.
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runRunCommand } from "../src/admin-run.js";
import { runRunnerCommand } from "../src/admin-runner.js";
import { openServer } from "../src/modules.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  vi.useRealTimers();
  while (cleanups.length) await cleanups.pop()!();
});

describe("scaffold-admin runner", () => {
  it("lists runners and assigns and unassigns their spaces, in process and from the built CLI", async () => {
    // A fresh Postgres schema the CLI's process shares; the temp dir holds the files it writes.
    const dir = mkdtempSync(join(tmpdir(), "scaffold-admin-runner-"));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const db = await freshDatabase();
    cleanups.push(db.drop);
    const url = db.url;
    const svc = await openServer({ databaseUrl: url, actor: { id: "admin", kind: "human" } });
    await svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
    await svc.services.spaces.createSpace({ name: "Mobile", key: "APP" });
    const bot = await svc.as({ id: "sandbox-bot", kind: "agent" });
    await bot.services.runners.register({ name: "sandbox-1", version: "0.1.0" });

    const lines: string[] = [];
    const run = (...args: string[]) => runRunnerCommand(svc, args, (l) => lines.push(l));
    await run("assign", "sandbox-1", "WEB");
    expect(lines.pop()).toBe("sandbox-1 works in: WEB.");
    await run("show", "sandbox-1");
    expect(lines).toEqual([expect.stringMatching(/^sandbox-1 \(rnr_\w+\): online, version 0\.1\.0$/), expect.stringContaining("registered by sandbox-bot"), "  spaces: WEB", "  budgets: none per run, none per task"]);
    await expect(run("assign", "sandbox-1")).rejects.toMatchObject({ code: "VALIDATION", message: "runner assign needs <SPACE>." });
    await expect(run("remove")).rejects.toMatchObject({ code: "VALIDATION", message: "runner remove needs <RUNNER>." });
    await expect(run("frobnicate")).rejects.toMatchObject({ code: "VALIDATION", message: "Unknown command: runner frobnicate" });
    await svc.close();

    // Needs the built dist (npm run build).
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^(SCAFFOLD_|TASKER_)/.test(k)) env[k] = v;
    Object.assign(env, { SCAFFOLD_DATABASE_URL: url, SCAFFOLD_DATA_DIR: dir });
    const admin = (...args: string[]) => promisify(execFile)(process.execPath, [fileURLToPath(new URL("../dist/admin.js", import.meta.url)), ...args], { env });
    expect((await admin("runner", "assign", "sandbox-1", "APP")).stdout).toBe("sandbox-1 works in: APP, WEB.\n");
    expect((await admin("runner", "unassign", "sandbox-1", "WEB")).stdout).toBe("sandbox-1 works in: APP.\n");
    expect((await admin("runner", "list")).stdout).toMatch(/^sandbox-1\s+online\s+0\.1\.0\s+last heartbeat \S+\s+spaces: APP\n$/);
    expect((await admin("--help")).stdout).toContain("scaffold-admin runner assign <RUNNER> <SPACE>");
    // RUN-15: removing it frees the name.
    expect((await admin("runner", "remove", "sandbox-1")).stdout).toMatch(/^Removed runner sandbox-1 \(rnr_\w+, registered by sandbox-bot\); its spaces were: APP\. The name is free again\.\n$/);
    expect((await admin("runner", "list")).stdout).toBe("No runners have registered yet.\n");
    await expect(admin("runner", "remove", "sandbox-1")).rejects.toMatchObject({ stderr: expect.stringContaining("NOT_FOUND") });
  }, 30_000);
});

// RUN-16 (decisions.md D80): `scaffold-admin run end` ends a lost runner's open run.
describe("scaffold-admin run end", () => {
  it("ends another runner's run once it is offline, in process and from the built CLI", async () => {
    const dir = mkdtempSync(join(tmpdir(), "scaffold-admin-run-"));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const db = await freshDatabase();
    cleanups.push(db.drop);
    const url = db.url;
    const svc = await openServer({ databaseUrl: url, actor: { id: "admin", kind: "human" } });
    await svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
    await svc.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Login" }, { title: "Signup" }] });
    const bot = await svc.as({ id: "sandbox-bot", kind: "agent" });
    // Registered two minutes ago, so it is offline now.
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() - 120_000 });
    await bot.services.runners.register({ name: "sandbox-1", version: "0.1.0" });
    await svc.services.runnerSpaces.assign("sandbox-1", "WEB");
    const first = await bot.services.runs.open("sandbox-1", { task: "WEB-1" });
    await bot.services.runStages.start(first.id, { stage: "build" });
    const second = await bot.services.runs.open("sandbox-1", { task: "WEB-2" });
    vi.useRealTimers();

    const lines: string[] = [];
    const run = (args: string[], opts: { status?: string; reason?: string; stage?: string } = {}) => runRunCommand(svc, args, opts, (l) => lines.push(l));
    await expect(run(["end"])).rejects.toMatchObject({ code: "VALIDATION", message: "run end needs <RUN>." });
    await expect(run(["end", first.id])).rejects.toMatchObject({ code: "VALIDATION", message: "run end needs --reason." });
    await expect(run(["end", first.id], { reason: "x", status: "done" })).rejects.toMatchObject({ code: "VALIDATION", message: 'run end: --status "done" is not valid.' });
    await expect(run(["end", first.id, second.id], { reason: "x" })).rejects.toMatchObject({ code: "VALIDATION", message: `run end takes one run; got "${first.id}" and "${second.id}".` });
    await expect(run(["frob"])).rejects.toMatchObject({ code: "VALIDATION", message: "Unknown command: run frob" });
    await run(["end", first.id], { reason: "token lost", stage: "skipped" });
    expect(lines.pop()).toBe(`Ended run 1 of WEB-1 (${first.id}) as parked, for runner sandbox-1.`);
    await svc.close();

    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^(SCAFFOLD_|TASKER_)/.test(k)) env[k] = v;
    Object.assign(env, { SCAFFOLD_DATABASE_URL: url, SCAFFOLD_DATA_DIR: dir });
    const admin = (...args: string[]) => promisify(execFile)(process.execPath, [fileURLToPath(new URL("../dist/admin.js", import.meta.url)), ...args], { env });
    expect((await admin("run", "end", second.id, "--status", "failed", "--reason", "sandbox gone")).stdout).toBe(`Ended run 1 of WEB-2 (${second.id}) as failed, for runner sandbox-1.\n`);
    expect((await admin("--help")).stdout).toContain("scaffold-admin run end <RUN>");
    expect((await admin("runner", "remove", "sandbox-1")).stdout).toMatch(/^Removed runner sandbox-1/);
  }, 30_000);
});
