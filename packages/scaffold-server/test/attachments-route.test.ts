// DOCS-7: /api/attachments, validated against the shared shapes like the MCP tools, and the
// composition that shows attachments on get_task.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import { ScaffoldError } from "@scaffold/platform-core";
import type { Env } from "../src/env.js";
import { openServer, type ServerScaffold } from "../src/modules.js";
import { registerApiRoutes } from "../src/routes/index.js";
import { validationError } from "../src/validation-error.js";
import { freshDatabase, testDialect } from "../../tasker-core/test/db.js";

// Postgres has no SQLite file to keep files next to, so give it a data dir (docs.md §3).
let dataDir: string | null = null;
beforeAll(() => {
  if (testDialect === "postgres") vi.stubEnv("SCAFFOLD_DATA_DIR", (dataDir = mkdtempSync(join(tmpdir(), "scaffold-attachments-route-"))));
});
afterAll(() => {
  vi.unstubAllEnvs();
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
});

let svc: ServerScaffold;
let app: Hono<Env>;
let drop: () => Promise<void>;

beforeEach(async () => {
  const db = await freshDatabase();
  drop = db.drop;
  svc = await openServer({ databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
  await svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
  await svc.services.taskWrites.createTasks({ tasks: [{ title: "Login page" }] });
  await svc.services.collections.createCollection({ key: "arch", name: "Architecture" });
  await svc.services.docs.createDoc({ collection: "arch", title: "Overview" });
  app = new Hono<Env>();
  app.use(async (c, next) => {
    c.set("svc", svc);
    await next();
  });
  // The same mappings as index.ts, reduced to their status codes.
  app.onError((err, c) => {
    if (err instanceof ZodError) return c.json(validationError(err), 400);
    if (err instanceof ScaffoldError) return c.json(err.toJSON(), err.code === "NOT_FOUND" ? 404 : err.code === "CONFLICT" ? 409 : 400);
    return c.json({ error: String(err) }, 500);
  });
  registerApiRoutes(app);
});

afterEach(async () => {
  await svc.close();
  await drop();
});

const send = async (method: string, path: string, body?: unknown) => {
  const res = await app.request(path, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as any };
};

describe("/api/attachments", () => {
  it("attaches, lists, reorders and detaches a task's attachments", async () => {
    const asset = await svc.services.assets.createFromText({ text: "ok\n", filename: "run.log" });
    const page = await send("POST", "/api/attachments", { subject: "WEB-1", target: "doc://arch/overview", note: "design" });
    expect(page).toMatchObject({ status: 201, body: { subject: "task://WEB-1", uri: "doc://arch/overview", kind: "markdown", note: "design" } });
    const file = await send("POST", "/api/attachments", { subject: "WEB-1", target: asset.uri });
    expect(file).toMatchObject({ status: 201, body: { kind: "asset", media_type: "text/plain", content_url: asset.content_url } });

    expect((await send("GET", "/api/attachments?subject=WEB-1")).body.map((a: { uri: string }) => a.uri)).toEqual(["doc://arch/overview", asset.uri]);
    const reordered = await send("PUT", "/api/attachments/order", { subject: "WEB-1", order: [file.body.id, page.body.id] });
    expect(reordered.body.map((a: { id: string }) => a.id)).toEqual([file.body.id, page.body.id]);
    expect((await svc.services.tasks.getTask("WEB-1")).attachments!.map((a) => a.id)).toEqual([file.body.id, page.body.id]);
    expect((await svc.services.tasks.queryTasks({})).tasks[0]!.attachment_count).toBe(2);

    const gone = await send("DELETE", `/api/attachments?subject=WEB-1&target=${encodeURIComponent(asset.uri)}`);
    expect(gone).toMatchObject({ status: 200, body: { detached: { uri: asset.uri } } });
    expect((await send("GET", "/api/attachments?subject=task://WEB-1")).body).toHaveLength(1);
  });

  it("refuses invalid input, unknown tasks and targets, and repeats", async () => {
    expect((await send("POST", "/api/attachments", { subject: "WEB-1" })).status).toBe(400);
    expect((await send("GET", "/api/attachments")).status).toBe(400);
    expect((await send("POST", "/api/attachments", { subject: "WEB-9", target: "doc://arch/overview" })).status).toBe(404);
    expect((await send("POST", "/api/attachments", { subject: "WEB-1", target: "doc://arch/nope" })).status).toBe(404);
    expect((await send("POST", "/api/attachments", { subject: "WEB-1", target: "doc://arch/overview" })).status).toBe(201);
    expect((await send("POST", "/api/attachments", { subject: "WEB-1", target: "doc://arch/overview" })).status).toBe(409);
    expect((await send("PUT", "/api/attachments/order", { subject: "WEB-1", order: ["att_x"] })).status).toBe(400);
    expect((await send("DELETE", "/api/attachments?subject=WEB-1&target=doc://arch/nope")).status).toBe(404);
  });
});
