// RUN-7 (docs/suite/runner.md §4 and §7): a runner's open questions over HTTP, for the runner page:
// its parked runs that are still their task's latest attempt, while the task is in review, read with
// the reader's own Tasker services.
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

describe("/api/runners/:runner/questions", () => {
  it("lists the runner's parked runs whose task waits in review, with the task's question", async () => {
    const a = app();
    const runner = await issue("sandbox-bot", "agent", "member");
    const admin = await issue("alice", "human", "admin");
    const reader = await issue("bob", "human", "member");
    await call(a, "POST", "/api/runners", runner, { name: "sandbox-1", version: "1" });
    await call(a, "PUT", "/api/runners/sandbox-1/spaces/WEB", admin);
    expect(await call(a, "GET", "/api/runners/sandbox-1/questions", reader)).toEqual({ status: 200, body: [] });

    const id = (await call(a, "POST", "/api/runners/sandbox-1/runs", runner, { task: "WEB-1" })).body.id as string;
    await call(a, "POST", "/api/tasks/WEB-1/comments", runner, { kind: "question", body: "A day or a week?" });
    await call(a, "PATCH", "/api/tasks/WEB-1", runner, { status: "review" });
    await call(a, "PATCH", `/api/runs/${id}`, runner, { status: "parked" });

    const listed = await call(a, "GET", "/api/runners/sandbox-1/questions", reader);
    expect(listed).toMatchObject({ status: 200, body: [{ run: { id, status: "parked" }, task: { ref: "WEB-1", status_category: "review" }, question: { author: "sandbox-bot", body: "A day or a week?" } }] });
    expect((await call(a, "GET", "/api/runners/nobody/questions", reader)).status).toBe(404);
  });
});
