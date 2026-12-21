// GH-4: `scaffold-admin github repo set|show|clear` (docs/suite/github.md §4, decisions.md D64).
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createGitHubModule } from "@scaffold/github-core";
import { Scaffold } from "@scaffold/platform-core";
import { taskerModule } from "@scaffold/tasker-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runGitHubCommand } from "../src/admin-github.js";
import { openServer } from "../src/modules.js";
import { FakeGitHub } from "../../github-core/test/fake-github.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const TOKEN = "github_pat_11AAAAAAA0clireposecret9fQ2";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  while (cleanups.length) await cleanups.pop()!();
});

describe("runGitHubCommand repo", () => {
  it("sets, shows and clears a space's repo", async () => {
    vi.stubEnv("SCAFFOLD_SECRET_KEY", randomBytes(32).toString("hex"));
    const fake = new FakeGitHub();
    fake.addRepo("acme/web", { default_branch: "trunk" });
    const db = await freshDatabase();
    cleanups.push(db.drop);
    const svc = await Scaffold.open({ modules: [taskerModule, createGitHubModule({ api: fake.factory })] as const, databaseUrl: db.url, actor: { id: "admin", kind: "human" } });
    cleanups.push(() => svc.close());
    await svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
    await svc.services.githubConnection.connect({ token: TOKEN });
    const lines: string[] = [];
    const repo = (...args: string[]) => runGitHubCommand(svc, "repo", { readToken: async () => TOKEN, args }, (l) => lines.push(l));

    expect(await repo("set", "WEB", "acme/web")).toBe(true);
    expect(lines.pop()).toMatch(/^WEB works against acme\/web \(https:\/\/github.com\/acme\/web, default branch trunk\), set by admin at /);
    await repo("show", "web");
    expect(lines.pop()).toMatch(/^WEB works against acme\/web/);
    await repo("clear", "WEB");
    expect(lines.pop()).toBe("Cleared WEB's GitHub repo (was acme/web).");
    await repo("show", "WEB");
    expect(lines.pop()).toBe("WEB has no GitHub repo.");
    await expect(repo("set", "WEB")).rejects.toMatchObject({ code: "VALIDATION", message: "github repo set needs <owner/name>.", hint: expect.stringContaining("github repo set <SPACE> <owner/name>") });
  });
});

describe("the built CLI", () => {
  // Needs the built dist (npm run build). A preload stands in for GitHub, so nothing reaches the network.
  it("sets and clears a space's repo against a Postgres schema", async () => {
    const dir = mkdtempSync(join(tmpdir(), "scaffold-admin-github-repo-"));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const preload = join(dir, "fake-github.mjs");
    writeFileSync(
      preload,
      `const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
      globalThis.fetch = async (url, init) => {
        if (new Headers(init?.headers).get("authorization") !== "Bearer ${TOKEN}") return json({ message: "Bad credentials" }, 401);
        if (String(url) === "https://api.github.com/user") return json({ login: "octocat" });
        if (String(url) === "https://api.github.com/repos/acme/web") return json({ id: 7, name: "web", owner: { login: "acme" }, default_branch: "main", private: false, html_url: "https://github.com/acme/web" });
        return json({ message: "Not Found" }, 404);
      };\n`,
    );
    const db = await freshDatabase();
    cleanups.push(db.drop);
    const databaseUrl = db.url;
    const setup = await openServer({ databaseUrl, actor: { id: "admin", kind: "human" } });
    await setup.services.spaces.createSpace({ name: "Website", key: "WEB" });
    await setup.services.spaces.createSpace({ name: "Mobile", key: "APP" });
    await setup.close();

    const base: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^(SCAFFOLD_|TASKER_|NODE_OPTIONS)/.test(k)) base[k] = v;
    Object.assign(base, { SCAFFOLD_DATABASE_URL: databaseUrl, SCAFFOLD_DATA_DIR: dir, SCAFFOLD_SECRET_KEY: randomBytes(32).toString("base64"), NODE_OPTIONS: `--import=${pathToFileURL(preload).href}` });
    const admin = (args: string[], stdin = "") =>
      new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
        const child = spawn(process.execPath, [fileURLToPath(new URL("../dist/admin.js", import.meta.url)), ...args], { env: base });
        let stdout = "";
        let stderr = "";
        child.stdout.on("data", (d) => (stdout += d));
        child.stderr.on("data", (d) => (stderr += d));
        child.on("close", (code) => resolve({ code, stdout, stderr }));
        child.stdin.end(stdin);
      });

    const notConnected = await admin(["github", "repo", "set", "WEB", "acme/web"]);
    expect(notConnected.code).toBe(1);
    expect(notConnected.stderr).toContain("VALIDATION: GitHub isn't connected.");
    expect((await admin(["github", "connect"], TOKEN)).code).toBe(0);

    const set = await admin(["github", "repo", "set", "WEB", "acme/web"]);
    expect(set.code).toBe(0);
    expect(set.stdout).toContain("WEB works against acme/web");
    expect((await admin(["github", "repo", "set", "APP", "acme/web"])).code).toBe(0);
    const unknown = await admin(["github", "repo", "set", "APP", "acme/nope"]);
    expect(unknown.code).toBe(1);
    expect(unknown.stderr).toContain("GitHub has no repository acme/nope");
    expect((await admin(["github", "repo", "clear", "APP"])).stdout).toContain("Cleared APP's GitHub repo (was acme/web).");
    expect((await admin(["github", "repo", "show", "WEB"])).stdout).toContain("WEB works against acme/web");
    expect((await admin(["github", "repo", "show", "APP"])).stdout).toContain("APP has no GitHub repo.");
    expect((await admin(["--help"])).stdout).toContain("scaffold-admin github repo set <SPACE> <owner/name>");
  }, 60_000);
});
