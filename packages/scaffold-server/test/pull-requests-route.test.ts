// GH-12 (docs/suite/github.md §5, §10): the task drawer's link and unlink routes. Linking fetches the PR
// from GitHub (a stubbed fetch); get_task then lists it under `pull_requests` and summaries carry
// `pr_summary`; unlinking leaves it out again.
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { ZodError } from "zod";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ScaffoldError } from "@scaffold/platform-core";
import { createAuthenticate } from "../src/auth.js";
import { ContentUrlSigner } from "../src/content-url-signer.js";
import type { Env } from "../src/env.js";
import { ERROR_STATUS } from "../src/error-status.js";
import { syncPasses } from "../src/github-sync-passes.js";
import { openServer, type ServerScaffold } from "../src/modules.js";
import { registerApiRoutes } from "../src/routes/index.js";
import { validationError } from "../src/validation-error.js";
import { freshDatabase, testDialect } from "../../tasker-core/test/db.js";

const GOOD = "github_pat_11AAAAAAA0reposecret9fQ2";
const pr = (number: number) => ({
  number,
  url: `https://github.com/Acme/Web/pull/${number}`,
  title: "Fix the login page",
  body: null,
  state: "OPEN",
  isDraft: false,
  updatedAt: "2026-12-09T05:00:00Z",
  mergedAt: null,
  closedAt: null,
  headRefName: "fix-login",
  baseRefName: "main",
  author: { login: "octocat" },
  reviewDecision: "APPROVED",
  repository: { databaseId: 4242, name: "Web", owner: { login: "Acme" } },
  commits: { nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }] },
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let dataDir: string | null = null;
beforeAll(() => {
  if (testDialect === "postgres") dataDir = mkdtempSync(join(tmpdir(), "scaffold-github-repos-route-"));
});
afterAll(() => {
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
});

let svc: ServerScaffold;
let drop: () => Promise<void>;

beforeEach(async () => {
  if (dataDir) vi.stubEnv("SCAFFOLD_DATA_DIR", dataDir);
  vi.stubEnv("SCAFFOLD_SECRET_KEY", randomBytes(32).toString("base64"));
  // GitHub: the viewer, and one repository (any spelling of acme/web, as GitHub matches names).
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (new Headers(init?.headers).get("authorization") !== `Bearer ${GOOD}`) return json({ message: "Bad credentials" }, 401);
    if (url === "https://api.github.com/user") return json({ login: "octocat" });
    if (url.toLowerCase() === "https://api.github.com/repos/acme/web") {
      return json({ id: 4242, name: "Web", owner: { login: "Acme" }, default_branch: "main", private: true, html_url: "https://github.com/Acme/Web" });
    }
    if (url === "https://api.github.com/graphql") {
      const { variables } = JSON.parse(String(init?.body)) as { variables: { number: number } };
      const n = variables.number;
      const pullRequest = n === 42 ? pr(42) : null;
      return json({ data: { rateLimit: null, repository: { pullRequest } }, ...(pullRequest ? {} : { errors: [{ type: "NOT_FOUND", message: "Could not resolve to a PullRequest" }] }) });
    }
    return json({ message: "Not Found" }, 404);
  });
  const db = await freshDatabase();
  drop = db.drop;
  svc = await openServer({ databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
  await svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
  await svc.services.spaces.createSpace({ name: "Mobile", key: "APP" });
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
  const res = await a.request(path, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as any };
};

const issue = async (actor: string, role: "admin" | "member") => (await svc.services.tokens.createToken({ actor, kind: "human", role })).token;

describe("/api/tasks/:ref/pull-requests", () => {
  it("links a PR by number, lists it on the task and its summary, and unlinks it", async () => {
    const a = app();
    const admin = await issue("alice", "admin");
    await call(a, "PUT", "/api/github/connection", admin, { token: GOOD });
    await call(a, "PUT", "/api/spaces/WEB/github", admin, { repo: "acme/web" });
    const [task] = (await svc.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Login" }] })).created;

    const linked = await call(a, "POST", `/api/tasks/${task!.ref}/pull-requests`, admin, { pull_request: "42" });
    expect(linked.status).toBe(201);
    expect(linked.body).toMatchObject({ task: "WEB-1", pull_request: { number: 42, repo: "Acme/Web", linked: "manual", review_decision: "approved", checks: "failing" } });

    const detail = (await call(a, "GET", "/api/tasks/WEB-1", admin)).body;
    expect(detail.pull_requests).toEqual([expect.objectContaining({ uri: "github-pr://Acme/Web/42", title: "Fix the login page", state: "open", draft: false, head_branch: "fix-login", author: "octocat" })]);
    const summary = (await call(a, "POST", "/api/tasks/query", admin, { space: "WEB" })).body;
    expect(summary.tasks[0].pr_summary).toEqual({ count: 1, state: "open", checks: "failing" });

    const unlinked = await call(a, "DELETE", `/api/tasks/WEB-1/pull-requests?pull_request=${encodeURIComponent("github-pr://Acme/Web/42")}`, admin);
    expect(unlinked).toMatchObject({ status: 200, body: { task: "WEB-1", unlinked: { number: 42 } } });
    expect("pull_requests" in (await call(a, "GET", "/api/tasks/WEB-1", admin)).body).toBe(false);
  });

  it("answers a space without a repo with 400, an unknown PR with 404 and a missing body with 400", async () => {
    const a = app();
    const admin = await issue("alice", "admin");
    await call(a, "PUT", "/api/github/connection", admin, { token: GOOD });
    await svc.services.taskWrites.createTasks({ space: "APP", tasks: [{ title: "No repo" }] });
    await svc.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Repo" }] });
    await call(a, "PUT", "/api/spaces/WEB/github", admin, { repo: "acme/web" });

    expect(await call(a, "POST", "/api/tasks/APP-1/pull-requests", admin, { pull_request: "42" })).toMatchObject({ status: 400, body: { error: "VALIDATION", hint: expect.stringContaining("repo") } });
    expect((await call(a, "POST", "/api/tasks/WEB-1/pull-requests", admin, { pull_request: "7" })).status).toBe(404);
    expect((await call(a, "POST", "/api/tasks/WEB-1/pull-requests", admin, {})).status).toBe(400);
    expect((await call(a, "DELETE", "/api/tasks/WEB-1/pull-requests?pull_request=42", admin)).status).toBe(404);
  });

  it("runs the PR automation after each, with the request's handle (GH-8)", async () => {
    const a = app();
    const admin = await issue("alice", "admin");
    await call(a, "PUT", "/api/github/connection", admin, { token: GOOD });
    await call(a, "PUT", "/api/spaces/WEB/github", admin, { repo: "acme/web" });
    await svc.services.processSettings.setProcessSetting({ space: "WEB", name: "pr_opened_moves_to_review", value: true });
    await svc.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Login" }] });
    const bob = await issue("bob", "member");
    // Tracked like sync passes, so shutdown waits for the run.
    const tracked = vi.spyOn(syncPasses, "run");

    expect((await call(a, "POST", "/api/tasks/WEB-1/pull-requests", bob, { pull_request: "42" })).status).toBe(201);
    expect(tracked).toHaveBeenCalledTimes(1);
    const task = await svc.services.tasks.getTask("WEB-1");
    expect(task.status_category).toBe("review");
    expect(task.recent_activity.find((e) => e.action === "status_changed")).toMatchObject({ actor: "github", via: "bob" });

    // The unlink is an event too: the run marks the removed link handled at once.
    expect((await call(a, "DELETE", "/api/tasks/WEB-1/pull-requests?pull_request=42", bob)).status).toBe(200);
    expect(await svc.services.prAutomation.run(svc.services)).toMatchObject({ handled: 0 });
  });
});
