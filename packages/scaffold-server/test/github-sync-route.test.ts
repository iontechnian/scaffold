// GH-7 (docs/suite/github.md §6, decisions.md D66): sync now over HTTP and the CLI, through the server's
// composition, against a stubbed GitHub (REST for the user and repo, GraphQL for pull requests): any
// signed-in caller syncs, PRs land on the tasks they name, a second press within 30 seconds is
// reported fresh, and admins see each repo's sync state in GET /api/github/connection.
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { ZodError } from "zod";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ScaffoldError } from "@scaffold/platform-core";
import { runGitHubCommand } from "../src/admin-github.js";
import { createAuthenticate } from "../src/auth.js";
import { ContentUrlSigner } from "../src/content-url-signer.js";
import type { Env } from "../src/env.js";
import { ERROR_STATUS } from "../src/error-status.js";
import { openServer, type ServerScaffold } from "../src/modules.js";
import { registerApiRoutes } from "../src/routes/index.js";
import { validationError } from "../src/validation-error.js";
import { freshDatabase, testDialect } from "../../tasker-core/test/db.js";

const GOOD = "github_pat_11AAAAAAA0syncsecret9fQ2";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let dataDir: string | null = null;
beforeAll(() => {
  if (testDialect === "postgres") dataDir = mkdtempSync(join(tmpdir(), "scaffold-github-sync-route-"));
});
afterAll(() => {
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
});

let svc: ServerScaffold;
let drop: () => Promise<void>;
let graphqlCalls = 0;

/** One open PR on acme/web, updated a minute ago, whose branch names WEB-1. */
const pullRequest = () => ({
  number: 7,
  url: "https://github.com/acme/web/pull/7",
  title: "Login form",
  body: "",
  state: "OPEN",
  isDraft: false,
  updatedAt: new Date(Date.now() - 60_000).toISOString(),
  mergedAt: null,
  closedAt: null,
  headRefName: "WEB-1-login-form",
  baseRefName: "main",
  author: { login: "octocat" },
  reviewDecision: null,
  repository: { databaseId: 4242, name: "web", owner: { login: "acme" } },
  commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }] },
});

beforeEach(async () => {
  if (dataDir) vi.stubEnv("SCAFFOLD_DATA_DIR", dataDir);
  vi.stubEnv("SCAFFOLD_SECRET_KEY", randomBytes(32).toString("base64"));
  graphqlCalls = 0;
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (new Headers(init?.headers).get("authorization") !== `Bearer ${GOOD}`) return json({ message: "Bad credentials" }, 401);
    if (url === "https://api.github.com/user") return json({ login: "octocat" });
    if (url === "https://api.github.com/repos/acme/web") return json({ id: 4242, name: "web", owner: { login: "acme" }, default_branch: "main", private: true, html_url: "https://github.com/acme/web" });
    if (url === "https://api.github.com/graphql") {
      graphqlCalls++;
      return json({
        data: {
          rateLimit: { limit: 5000, remaining: 4990, resetAt: new Date(Date.now() + 3600_000).toISOString() },
          repository: { pullRequests: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [pullRequest()] } },
        },
      });
    }
    return json({ message: "Not Found" }, 404);
  });
  const db = await freshDatabase();
  drop = db.drop;
  svc = await openServer({ databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
  await svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
  await svc.services.spaces.createSpace({ name: "Mobile", key: "APP" });
  await svc.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Login form" }] });
});

afterEach(async () => {
  await svc.close();
  await drop();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const app = () => {
  const a = new Hono<Env>();
  a.onError((err, c) => {
    if (err instanceof ScaffoldError) return c.json(err.toJSON(), ERROR_STATUS[err.code] ?? 400);
    if (err instanceof ZodError) return c.json(validationError(err), 400);
    return c.json({ error: String(err) }, 500);
  });
  a.use("/api/*", createAuthenticate(svc, "token", new ContentUrlSigner(randomBytes(32))));
  registerApiRoutes(a);
  return a;
};

const call = async (a: Hono<Env>, method: string, path: string, token: string, body?: unknown) => {
  const res = await a.request(path, { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as any };
};

const issue = async (actor: string, role: "admin" | "member") => (await svc.services.tokens.createToken({ actor, kind: "human", role })).token;

describe("POST /api/github/sync", () => {
  it("reports why nothing was synced before GitHub is connected", async () => {
    const a = app();
    const member = await issue("bob", "member");
    const res = await call(a, "POST", "/api/github/sync", member);
    expect(res).toMatchObject({ status: 200, body: { skipped: { message: "GitHub isn't connected." }, repos: [] } });
  });

  it("lets any signed-in caller sync now; PRs land on their tasks, a second press is fresh, admins see the state", async () => {
    const a = app();
    const admin = await issue("alice", "admin");
    await call(a, "PUT", "/api/github/connection", admin, { token: GOOD });
    await call(a, "PUT", "/api/spaces/WEB/github", admin, { repo: "acme/web" });
    const member = await issue("bob", "member");

    const first = await call(a, "POST", "/api/github/sync", member, {});
    expect(first.status).toBe(200);
    expect(first.body.repos).toEqual([expect.objectContaining({ repo: "acme/web", spaces: ["WEB"], outcome: "synced", pull_requests: 1, changed: 1 })]);
    const task = (await call(a, "GET", "/api/tasks/WEB-1", member)).body;
    expect(task.pull_requests).toEqual([expect.objectContaining({ uri: "github-pr://acme/web/7", state: "open", checks: "passing" })]);

    const calls = graphqlCalls;
    const again = await call(a, "POST", "/api/github/sync", member, { space: "WEB" });
    expect(again.body.repos.map((r: { outcome: string }) => r.outcome)).toEqual(["fresh"]);
    expect(graphqlCalls).toBe(calls);

    const status = (await call(a, "GET", "/api/github/connection", admin)).body;
    expect(status.repos).toEqual([expect.objectContaining({ repo: "acme/web", spaces: ["WEB"], last_error: null, syncing: false, last_synced_at: expect.any(String) })]);
    expect("repos" in (await call(a, "GET", "/api/github/connection", member)).body).toBe(false);
  });

  it("runs the PR automation after the pass, with the caller's handle (GH-8)", async () => {
    const a = app();
    const admin = await issue("alice", "admin");
    await call(a, "PUT", "/api/github/connection", admin, { token: GOOD });
    await call(a, "PUT", "/api/spaces/WEB/github", admin, { repo: "acme/web" });
    await svc.services.processSettings.setProcessSetting({ space: "WEB", name: "pr_opened_moves_to_review", value: true });
    const member = await issue("bob", "member");
    expect((await call(a, "POST", "/api/github/sync", member, {})).status).toBe(200);
    const task = await svc.services.tasks.getTask("WEB-1");
    expect(task.status_category).toBe("review");
    expect(task.recent_activity.find((e) => e.action === "status_changed")).toMatchObject({ actor: "github", via: "bob" });
  });

  it("answers a space without a repo with 400 and an unknown one with 404", async () => {
    const a = app();
    const admin = await issue("alice", "admin");
    await call(a, "PUT", "/api/github/connection", admin, { token: GOOD });
    expect(await call(a, "POST", "/api/github/sync", admin, { space: "APP" })).toMatchObject({ status: 400, body: { error: "VALIDATION", hint: expect.stringContaining("github repo set") } });
    expect((await call(a, "POST", "/api/github/sync", admin, { space: "NOPE" })).status).toBe(404);
  });
});

describe("scaffold-admin github sync", () => {
  it("syncs now and prints one line per repo, then runs the PR automation as the CLI; github status lists the repos", async () => {
    await svc.services.githubConnection.connect({ token: GOOD });
    await svc.services.spaceRepos.set("WEB", { repo: "acme/web" });
    await svc.services.processSettings.setProcessSetting({ space: "WEB", name: "pr_opened_moves_to_review", value: true });
    const lines: string[] = [];
    await runGitHubCommand(svc, "sync", { readToken: async () => "", args: ["WEB"] }, (l) => lines.push(l));
    expect(lines).toEqual(["acme/web (WEB): synced, 1 pull request read, 1 changed", "WEB-1 moved to review (its pull requests)"]);
    expect((await svc.services.tasks.getTask("WEB-1")).recent_activity.find((e) => e.action === "status_changed")).toMatchObject({ actor: "github", via: "elly" });
    lines.length = 0;
    await runGitHubCommand(svc, "sync", { readToken: async () => "", args: [] }, (l) => lines.push(l));
    expect(lines[0]).toMatch(/^acme\/web \(WEB\): skipped, synced at .* \(less than 30 seconds ago\)$/);
    lines.length = 0;
    await runGitHubCommand(svc, "status", { readToken: async () => "" }, (l) => lines.push(l));
    expect(lines).toContain("  repos:");
    expect(lines.some((l) => /^ {4}acme\/web \(WEB\): last synced \d{4}-/.test(l))).toBe(true);
  });
});
