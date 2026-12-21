// GH-3: `scaffold-admin github connect|status|disconnect` (docs/suite/github.md §3, decisions.md
// D63). The token comes from SCAFFOLD_GITHUB_TOKEN or stdin, never argv, and is never printed.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, Readable } from "node:stream";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createGitHubModule } from "@scaffold/github-core";
import { Scaffold } from "@scaffold/platform-core";
import { taskerModule } from "@scaffold/tasker-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readGitHubToken, runGitHubCommand } from "../src/admin-github.js";
import { FakeGitHub } from "../../github-core/test/fake-github.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const TOKEN = "github_pat_11AAAAAAA0clisecretvalue9fQ2";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  while (cleanups.length) await cleanups.pop()!();
});

describe("runGitHubCommand", () => {
  it("connects, shows the status and disconnects, never printing the token", async () => {
    vi.stubEnv("SCAFFOLD_SECRET_KEY", randomBytes(32).toString("hex"));
    const fake = new FakeGitHub();
    fake.validTokens = new Set([TOKEN]);
    const db = await freshDatabase();
    cleanups.push(db.drop);
    const svc = await Scaffold.open({ modules: [taskerModule, createGitHubModule({ api: fake.factory })] as const, databaseUrl: db.url, actor: { id: "admin", kind: "human" } });
    cleanups.push(() => svc.close());
    const lines: string[] = [];
    const run = (cmd: string) => runGitHubCommand(svc, cmd, { readToken: async () => `${TOKEN}\n` }, (l) => lines.push(l));

    await run("status");
    expect(lines.pop()).toMatch(/not connected/);
    expect(await run("connect")).toBe(true);
    expect(lines[0]).toBe("Connected to GitHub as octocat (token ending 9fQ2), status ok.");
    lines.length = 0;
    await run("status");
    expect(lines.join("\n")).toContain("scopes: not reported (fine-grained token)");
    await run("disconnect");
    expect(lines.pop()).toMatch(/^Disconnected GitHub/);
    expect(lines.join("\n")).not.toContain(TOKEN);
    expect(await run("sync-everything")).toBe(false);
  });
});

describe("readGitHubToken", () => {
  it("reads SCAFFOLD_GITHUB_TOKEN, else piped stdin, and refuses a terminal", async () => {
    const piped = (text: string) => Object.assign(Readable.from([Buffer.from(text)]), { isTTY: false }) as unknown as NodeJS.ReadStream;
    expect(await readGitHubToken({ SCAFFOLD_GITHUB_TOKEN: "ghp_env" }, piped("ghp_stdin"))).toBe("ghp_env");
    expect(await readGitHubToken({}, piped("ghp_stdin\n"))).toBe("ghp_stdin\n");
    const tty = Object.assign(Readable.from([]), { isTTY: true }) as unknown as NodeJS.ReadStream;
    await expect(readGitHubToken({}, tty)).rejects.toMatchObject({ code: "VALIDATION", hint: expect.stringContaining("SCAFFOLD_GITHUB_TOKEN") });
    // A stdin left open with nothing on it fails instead of hanging.
    const open = Object.assign(new PassThrough(), { isTTY: false }) as unknown as NodeJS.ReadStream;
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", onUnhandled);
    try {
      await expect(readGitHubToken({}, open, 50)).rejects.toMatchObject({ code: "VALIDATION", message: expect.stringContaining("No GitHub token arrived"), hint: expect.stringContaining("-T") });
      // Destroying the stream ends the pending read with ERR_STREAM_PREMATURE_CLOSE; that must not surface as unhandled.
      await new Promise((r) => setTimeout(r, 50));
      expect(open.destroyed).toBe(true);
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });
});

describe("the built CLI", () => {
  // Needs the built dist (npm run build). A preload stands in for GitHub's GET /user, so nothing reaches the network.
  it("connects from stdin or SCAFFOLD_GITHUB_TOKEN against a Postgres schema, shows the status and disconnects", async () => {
    const dir = mkdtempSync(join(tmpdir(), "scaffold-admin-github-"));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const db = await freshDatabase();
    cleanups.push(db.drop);
    const preload = join(dir, "fake-github.mjs");
    writeFileSync(
      preload,
      `globalThis.fetch = async (url, init) => {
        const ok = String(url) === "https://api.github.com/user" && new Headers(init?.headers).get("authorization") === "Bearer ${TOKEN}";
        return ok
          ? new Response(JSON.stringify({ login: "octocat" }), { status: 200, headers: { "content-type": "application/json", "x-oauth-scopes": "repo" } })
          : new Response(JSON.stringify({ message: "Bad credentials" }), { status: 401, headers: { "content-type": "application/json" } });
      };\n`,
    );
    const base: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^(SCAFFOLD_|TASKER_|NODE_OPTIONS)/.test(k)) base[k] = v;
    Object.assign(base, { SCAFFOLD_DATABASE_URL: db.url, SCAFFOLD_DATA_DIR: dir, NODE_OPTIONS: `--import=${pathToFileURL(preload).href}` });
    const key = randomBytes(32).toString("base64");
    const admin = (args: string[], opts: { env?: Record<string, string>; stdin?: string } = {}) =>
      new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
        const child = spawn(process.execPath, [fileURLToPath(new URL("../dist/admin.js", import.meta.url)), ...args], { env: { ...base, ...opts.env } });
        let stdout = "";
        let stderr = "";
        child.stdout.on("data", (d) => (stdout += d));
        child.stderr.on("data", (d) => (stderr += d));
        child.on("close", (code) => resolve({ code, stdout, stderr }));
        child.stdin.end(opts.stdin ?? "");
      });

    expect((await admin(["github", "status"])).stdout).toContain("GitHub is not connected");
    const noKey = await admin(["github", "connect"], { stdin: TOKEN });
    expect(noKey.code).toBe(1);
    expect(noKey.stderr).toContain("SCAFFOLD_SECRET_KEY");
    expect(noKey.stderr).toContain("openssl rand -base64 32");

    const refused = await admin(["github", "connect"], { env: { SCAFFOLD_SECRET_KEY: key }, stdin: "ghp_wrong" });
    expect(refused.code).toBe(1);
    expect(refused.stderr).toContain("GitHub refused the token");

    const connected = await admin(["github", "connect"], { env: { SCAFFOLD_SECRET_KEY: key }, stdin: `${TOKEN}\n` });
    expect(connected.code).toBe(0);
    expect(connected.stdout).toContain("Connected to GitHub as octocat (token ending 9fQ2), status ok.");
    expect(connected.stdout).toContain("scopes: repo");
    const fromEnv = await admin(["github", "connect"], { env: { SCAFFOLD_SECRET_KEY: key, SCAFFOLD_GITHUB_TOKEN: TOKEN } });
    expect(fromEnv.code).toBe(0);

    expect((await admin(["github", "status"], { env: { SCAFFOLD_SECRET_KEY: key } })).stdout).toContain("status ok");
    const locked = await admin(["github", "status"]);
    expect(locked.stdout).toContain("status locked");
    expect(locked.stdout).toContain("SCAFFOLD_SECRET_KEY isn't set");

    expect((await admin(["github", "disconnect"])).stdout).toContain("Disconnected GitHub");
    expect((await admin(["github", "disconnect"])).stderr).toContain("CONFLICT: GitHub isn't connected.");
    for (const r of [connected, fromEnv, locked, refused]) expect(r.stdout + r.stderr).not.toContain(TOKEN);
  }, 60_000);
});
