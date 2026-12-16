// RUN-8 (docs/suite/runner.md §5): a build agent's briefing over HTTP, for anyone signed in, read
// through the request's own Tasker services, with get_task's enrichers as the server composes them.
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

describe("/api/briefings/:task", () => {
  it("answers the briefing with its markdown for any signed-in caller", async () => {
    const a = app();
    await svc.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Signup", description: "After WEB-1, see D12 (3).", depends_on: ["WEB-1"] }] });
    await svc.services.taskWrites.updateTask({ task: "WEB-1", metadata: { files: ["src/login.ts"] } });
    const member = await issue("sandbox-bot", "agent", "member");
    const res = await call(a, "GET", "/api/briefings/WEB-2?comments=0", member);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      task: { ref: "WEB-2", depends_on: [{ ref: "WEB-1" }], comments: [] },
      mentions: { decisions: [{ id: "D12", parts: ["3"] }], tasks: ["WEB-1"] },
      related: [{ ref: "WEB-1", relations: ["depends_on", "mentioned"], files: ["src/login.ts"] }],
      files: [{ path: "src/login.ts", tasks: ["WEB-1"] }],
      open_pull_requests: [],
    });
    expect(res.body.markdown).toContain("# Briefing for WEB-2: Signup");
    expect((await call(a, "GET", "/api/briefings/WEB-99", member)).status).toBe(404);
    expect((await call(a, "GET", "/api/briefings/WEB-2?comments=500", member)).status).toBe(400);
  });
});
