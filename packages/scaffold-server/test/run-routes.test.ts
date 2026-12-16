// RUN-4 (docs/suite/runner.md §5 and §7, decisions.md D78): runs over HTTP. A runner opens a run,
// records stages, usage and decisions, moves it through its statuses and lists its open runs with its
// agent token; another actor gets 403; anyone signed in reads a task's runs and a run; the entries
// land in the task's history through the server's composition (RunnerNeeds.subjectActivity).
import { randomBytes } from "node:crypto";
import { Hono } from "hono";
import { ZodError } from "zod";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ScaffoldError } from "@scaffold/platform-core";
import { createAuthenticate } from "../src/auth.js";
import { ContentUrlSigner } from "../src/content-url-signer.js";
import type { Env } from "../src/env.js";
import { ERROR_STATUS } from "../src/error-status.js";
import { openServer, type ServerScaffold } from "../src/modules.js";
import { registerApiRoutes } from "../src/routes/index.js";
import { validationError } from "../src/validation-error.js";
import { sharedTestDatabase } from "../../tasker-core/test/db.js";

let svc: ServerScaffold;
let drop: () => Promise<void>;

beforeEach(async () => {
  const db = await sharedTestDatabase();
  drop = db.drop;
  svc = await openServer({ databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
  await svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
  await svc.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Login" }] });
});

afterEach(async () => {
  await svc.close();
  await drop();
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

const issue = async (actor: string, kind: "agent" | "human", role: "admin" | "member") => (await svc.services.tokens.createToken({ actor, kind, role })).token;

describe("/api/runs", () => {
  it("lets a runner open a run, record stages, usage and decisions, change its status and list its open runs; anyone reads them", async () => {
    const a = app();
    const runner = await issue("sandbox-bot", "agent", "member");
    const admin = await issue("alice", "human", "admin");
    const reader = await issue("bob", "human", "member");
    await call(a, "POST", "/api/runners", runner, { name: "sandbox-1", version: "1" });

    expect((await call(a, "POST", "/api/runners/sandbox-1/runs", runner, { task: "WEB-1" })).status).toBe(403);
    await call(a, "PUT", "/api/runners/sandbox-1/spaces/WEB", admin);
    const opened = await call(a, "POST", "/api/runners/sandbox-1/runs", runner, { task: "WEB-1", build_session_id: "s-1" });
    expect(opened).toMatchObject({ status: 200, body: { attempt: 1, status: "active", task: { ref: "WEB-1" }, build_session_id: "s-1" } });
    const id = opened.body.id as string;
    expect((await call(a, "POST", "/api/runners/sandbox-1/runs", runner, { task: "WEB-1" })).status).toBe(409);

    const stage = await call(a, "POST", `/api/runs/${id}/stages`, runner, { stage: "build", session_id: "s-1", model: "claude-opus-4-5" });
    expect(stage).toMatchObject({ status: 200, body: { seq: 1, stage: "build", status: "running" } });
    expect((await call(a, "POST", `/api/runs/${id}/stages`, runner, { stage: "nap" })).status).toBe(400);
    expect((await call(a, "PATCH", `/api/runs/${id}/stages/${stage.body.id}`, reader, { status: "failed" })).status).toBe(403);
    const ended = await call(a, "PATCH", `/api/runs/${id}/stages/${stage.body.id}`, runner, { status: "succeeded", usage: { input_tokens: 100, output_tokens: 10, total_cost_usd: 0.05, service_tier: "standard", server_tool_use: { web_search_requests: 0 } } });
    expect(ended.body).toMatchObject({ status: "succeeded", usage: { input_tokens: 100, output_tokens: 10, cache_read_tokens: 0, cache_write_tokens: 0, cost_usd: 0.05 } });
    expect(Object.keys(ended.body.usage)).not.toContain("service_tier");
    const decided = await call(a, "POST", `/api/runs/${id}/decisions`, runner, { point: "merge_conflict", decision: "resolve", reason: "Trivial", usage: { input_tokens: 5 } });
    expect(decided).toMatchObject({ status: 200, body: { point: "merge_conflict", decision: "resolve", payload: null } });
    expect((await call(a, "POST", `/api/runs/${id}/decisions`, runner, { point: "merge_conflict", decision: "dismiss", reason: "x" })).status).toBe(400);

    const waiting = await call(a, "PATCH", `/api/runs/${id}`, runner, { status: "waiting", pr: "https://github.com/acme/web/pull/3" });
    expect(waiting.body).toMatchObject({ status: "waiting", pr: "https://github.com/acme/web/pull/3", usage: { input_tokens: 105, cost_usd: 0.05 } });
    expect((await call(a, "PATCH", `/api/runs/${id}`, admin, { status: "failed" })).status).toBe(403);
    expect((await call(a, "GET", "/api/runners/sandbox-1/runs", runner)).body.map((r: { id: string }) => r.id)).toEqual([id]);

    const byTask = await call(a, "GET", "/api/runs?task=WEB-1", reader);
    expect(byTask.body).toHaveLength(1);
    expect(byTask.body[0]).toMatchObject({ id, stages: [{ stage: "build" }], decisions: [{ decision: "resolve" }] });
    expect((await call(a, "GET", `/api/runs/${id}`, reader)).body.id).toBe(id);
    expect((await call(a, "GET", "/api/runs", reader)).status).toBe(400);
    expect((await call(a, "GET", "/api/runs/run_0000000000000000000", reader)).status).toBe(404);

    expect((await call(a, "PATCH", `/api/runs/${id}`, runner, { status: "closed", reason: "closed unmerged" })).body).toMatchObject({ status: "closed", open: false });
    expect((await call(a, "PATCH", `/api/runs/${id}`, runner, { status: "active" })).status).toBe(409);
    expect((await call(a, "GET", "/api/runners/sandbox-1/runs", runner)).body).toEqual([]);

    // In the task's history.
    const history = (await call(a, "GET", "/api/activity?task=WEB-1", reader)).body.entries.map((e: { summary: string }) => e.summary);
    expect(history).toEqual(expect.arrayContaining(["sandbox-bot opened run 1 of WEB-1 on runner sandbox-1", "sandbox-bot moved run 1 of WEB-1 to closed (closed unmerged)"]));
  });
});
