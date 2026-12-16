// RUN-5: claiming and releasing a task over HTTP, for the runner (docs/suite/runner.md §4).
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

describe("/api/tasks/:ref/claim and /release", () => {
  it("claims a task with a lease and releases it into another status, as claim_task and release_task do", async () => {
    const a = app();
    const bot = await issue("bot", "agent", "member");
    const claimed = await call(a, "POST", "/api/tasks/WEB-1/claim", bot, { lease_minutes: 30 });
    expect(claimed.status).toBe(200);
    expect(claimed.body.claimed).toMatchObject({ ref: "WEB-1", status_category: "in_progress", assignees: ["bot"] });

    const other = await issue("eve", "agent", "member");
    const taken = await call(a, "POST", "/api/tasks/WEB-1/release", other, {});
    expect(taken.status).toBe(409);

    const released = await call(a, "POST", "/api/tasks/WEB-1/release", bot, { status: "review", comment: "Handed over." });
    expect(released.status).toBe(200);
    expect(released.body).toMatchObject({ ref: "WEB-1", status_category: "review" });
    expect(released.body.description).toBeUndefined();
  });

  it("rejects a bad body with the validation error", async () => {
    const bot = await issue("bot", "agent", "member");
    const res = await call(app(), "POST", "/api/tasks/WEB-1/claim", bot, { lease_minutes: 0 });
    expect(res.status).toBe(400);
  });
});
