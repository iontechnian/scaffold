// RUN-3: `scaffold-admin runner list|show|assign|unassign` (and RUN-15's `remove`) (docs/suite/runner.md §4), through
// runRunnerCommand and through the built CLI on a shared database.
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { runRunnerCommand } from "../src/admin-runner.js";
import { openServer } from "../src/modules.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

describe("scaffold-admin runner", () => {
  it("lists runners and assigns and unassigns their spaces, in process and from the built CLI", async () => {
    // A SQLite file, so the CLI's process shares the database (and Docs gets a data dir beside it).
    const dir = mkdtempSync(join(tmpdir(), "scaffold-admin-runner-"));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const url = `sqlite:${join(dir, "s.db")}`;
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
    expect(lines).toEqual([expect.stringMatching(/^sandbox-1 \(rnr_\w+\): online, version 0\.1\.0$/), expect.stringContaining("registered by sandbox-bot"), "  spaces: WEB"]);
    await expect(run("assign", "sandbox-1")).rejects.toMatchObject({ code: "VALIDATION", message: "runner assign needs <SPACE>." });
    await expect(run("remove")).rejects.toMatchObject({ code: "VALIDATION", message: "runner remove needs <RUNNER>." });
    await expect(run("frobnicate")).rejects.toMatchObject({ code: "VALIDATION", message: "Unknown command: runner frobnicate" });
    await svc.close();

    // Needs the built dist (npm run build).
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^(SCAFFOLD_|TASKER_)/.test(k)) env[k] = v;
    Object.assign(env, { SCAFFOLD_DATABASE_URL: url });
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
