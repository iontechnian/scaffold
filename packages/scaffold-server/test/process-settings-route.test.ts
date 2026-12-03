// TASKER-38: the process settings routes (Space settings) and the review gate over HTTP.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import { ScaffoldError } from "@scaffold/platform-core";
import type { Env } from "../src/env.js";
import { openServer, type ServerScaffold } from "../src/modules.js";
import { registerApiRoutes } from "../src/routes/index.js";
import { validationError } from "../src/validation-error.js";
import { freshDatabase, testDialect } from "../../tasker-core/test/db.js";

let dataDir: string | null = null;
beforeAll(() => {
  if (testDialect === "postgres") vi.stubEnv("SCAFFOLD_DATA_DIR", (dataDir = mkdtempSync(join(tmpdir(), "scaffold-process-route-"))));
});
afterAll(() => {
  vi.unstubAllEnvs();
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
});

let svc: ServerScaffold;
let drop: () => Promise<void>;
const STATUS: Record<string, 400 | 404 | 409> = { NOT_FOUND: 404, VALIDATION: 400, AMBIGUOUS: 400, CONFLICT: 409, BLOCKED: 409 };

/** An app whose requests run as `as` (the base handle, a human, by default). */
const appFor = (as: () => ServerScaffold) => {
  const app = new Hono<Env>();
  app.use(async (c, next) => {
    c.set("svc", as());
    await next();
  });
  app.onError((err, c) => {
    if (err instanceof ZodError) return c.json(validationError(err), 400);
    if (err instanceof ScaffoldError) return c.json(err.toJSON(), STATUS[err.code] ?? 400);
    return c.json({ error: String(err) }, 500);
  });
  registerApiRoutes(app);
  return app;
};

beforeEach(async () => {
  const db = await freshDatabase();
  drop = db.drop;
  svc = await openServer({ databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
  await svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
  await svc.services.taskWrites.createTasks({ tasks: [{ title: "Login page" }] });
});

afterEach(async () => {
  await svc.close();
  await drop();
});

const send = async (app: Hono<Env>, method: string, path: string, body?: unknown) => {
  const res = await app.request(path, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as any };
};

it("reads and sets a space's process settings; the gate blocks a review move until a human overrides it", async () => {
  const app = appFor(() => svc);
  expect((await send(app, "GET", "/api/spaces/WEB/process")).body).toMatchObject({ space: "WEB", settings: [{ name: "evidence_required_for_review", value: false, source: "default" }] });
  const set = await send(app, "PUT", "/api/spaces/WEB/process", { name: "evidence_required_for_review", value: true });
  expect(set.status).toBe(200);
  expect(set.body.settings[0]).toMatchObject({ value: true, source: "space", updated_by: "elly" });
  expect((await send(app, "PUT", "/api/spaces/WEB/process", { name: "nope", value: true })).status).toBe(400);

  const blocked = await send(app, "PATCH", "/api/tasks/WEB-1", { status: "review" });
  expect(blocked.status).toBe(409);
  expect(blocked.body).toMatchObject({ error: "BLOCKED", details: { gate: "evidence_required_for_review" } });
  const moved = await send(app, "PATCH", "/api/tasks/WEB-1", { status: "review", override_evidence: true });
  expect(moved.status).toBe(200);
  expect(moved.body.status_category).toBe("review");
});

it("refuses agents", async () => {
  const agent = await svc.as({ id: "bot", kind: "agent" });
  const res = await send(appFor(() => agent), "PUT", "/api/spaces/WEB/process", { name: "evidence_required_for_review", value: true });
  expect(res.status).toBe(400);
  expect(res.body.message).toContain("Only humans");
});
