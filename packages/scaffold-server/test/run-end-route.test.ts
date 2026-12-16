// RUN-16 (decisions.md D80): an admin ends a lost runner's open run over HTTP, then removes the runner;
// members get 403, and the run's end lands in the task's history.
import { randomBytes } from "node:crypto";
import { Hono } from "hono";
import { ZodError } from "zod";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
  vi.useRealTimers();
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

describe("POST /api/runs/:run/end", () => {
  it("lets an admin end a lost runner's open run, with its running stage, then remove the runner; members get 403", async () => {
    const a = app();
    const runner = await issue("sandbox-bot", "agent", "member");
    const admin = await issue("alice", "human", "admin");
    const member = await issue("bob", "human", "member");
    await call(a, "POST", "/api/runners", runner, { name: "sandbox-1", version: "1" });
    await call(a, "PUT", "/api/runners/sandbox-1/spaces/WEB", admin);
    const id = (await call(a, "POST", "/api/runners/sandbox-1/runs", runner, { task: "WEB-1" })).body.id as string;
    await call(a, "POST", `/api/runs/${id}/stages`, runner, { stage: "build" });
    // The runner's token is lost; it stops beating.
    await call(a, "DELETE", "/api/runners/sandbox-1", admin).then((r) => expect(r).toMatchObject({ status: 409, body: { hint: expect.stringContaining(`POST /api/runs/<run>/end`) } }));
    expect((await call(a, "POST", `/api/runs/${id}/end`, admin, { reason: "token lost", stage_status: "failed" })).status).toBe(409); // still online
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 120_000 });

    expect((await call(a, "POST", `/api/runs/${id}/end`, member, { reason: "token lost", stage_status: "failed" })).status).toBe(403);
    expect((await call(a, "POST", `/api/runs/${id}/end`, admin, {})).status).toBe(400);
    expect((await call(a, "POST", `/api/runs/${id}/end`, admin, { reason: "token lost" })).body).toMatchObject({ error: "CONFLICT", hint: expect.stringContaining("stage_status") });
    const ended = await call(a, "POST", `/api/runs/${id}/end`, admin, { reason: "token lost", stage_status: "failed" });
    expect(ended).toMatchObject({ status: 200, body: { status: "parked", open: false, stages: [{ stage: "build", status: "failed" }] } });
    const history = (await call(a, "GET", "/api/activity?task=WEB-1", member)).body.entries.map((e: { summary: string }) => e.summary);
    expect(history).toContain("alice ended run 1 of WEB-1 as parked (for runner sandbox-1: token lost)");
    expect((await call(a, "DELETE", "/api/runners/sandbox-1", admin)).status).toBe(200);
  });
});
