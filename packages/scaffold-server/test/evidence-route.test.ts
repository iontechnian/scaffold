// TASKER-37: the evidence routes, and the composition that gives Tasker Docs' DocsAssetPort, so
// evidence checks real assets (pending ones included) and shows them on get_task.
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
  if (testDialect === "postgres") vi.stubEnv("SCAFFOLD_DATA_DIR", (dataDir = mkdtempSync(join(tmpdir(), "scaffold-evidence-route-"))));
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

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
async function* bytes(b: Buffer) {
  yield new Uint8Array(b);
}

describe("evidence routes", () => {
  it("adds, lists, updates and withdraws evidence with real assets and links", async () => {
    const before = await svc.services.assets.createFromStream({ filename: "before.png" }, bytes(PNG));
    const { uploads } = await svc.services.uploads.requestUploads({ files: [{ filename: "after.png" }] }, "http://127.0.0.1:1");
    const log = await svc.services.assets.createFromText({ text: "ok\n", filename: "run.log" });
    const added = await send("POST", "/api/tasks/WEB-1/evidence", {
      title: "Login page renders",
      sections: [
        { kind: "before_after", before: [{ asset: before.uri }], after: [{ asset: uploads[0]!.uri }] },
        { kind: "test_run", command: "npm test", passed: true, output_asset: log.uri },
        { kind: "link", url: "doc://arch/" },
      ],
    });
    expect(added).toMatchObject({
      status: 201,
      body: {
        task_ref: "WEB-1",
        sections: [
          { before: [{ asset: before.uri, status: "ready", width: 1, content_url: before.content_url }], after: [{ asset: uploads[0]!.uri, status: "pending" }] },
          { output_asset: { asset: log.uri, media_type: "text/plain" } },
          { url: "doc://arch/", link_title: "Architecture" },
        ],
      },
    });
    expect((await svc.services.tasks.getTask("WEB-1")).evidence.map((e) => e.id)).toEqual([added.body.id]);

    // Docs' port: an unknown asset is NOT_FOUND, a log among screenshots is refused.
    expect((await send("POST", "/api/tasks/WEB-1/evidence", { title: "x", sections: [{ kind: "images", images: [{ asset: "asset://ast_00000000000000000000" }] }] })).status).toBe(404);
    expect((await send("POST", "/api/tasks/WEB-1/evidence", { title: "x", sections: [{ kind: "images", images: [{ asset: log.uri }] }] })).status).toBe(400);
    expect((await send("POST", "/api/tasks/WEB-1/evidence", { title: "x", sections: [{ kind: "chart" }] })).status).toBe(400);

    const updated = await send("PATCH", `/api/evidence/${added.body.id}`, { summary: "Renders on mobile too.", expected_version: 1 });
    expect(updated).toMatchObject({ status: 200, body: { summary: "Renders on mobile too.", version: 2 } });
    expect((await send("PATCH", `/api/evidence/${added.body.id}`, { title: "y", expected_version: 1 })).status).toBe(409);
    const withdrawn = await send("POST", `/api/evidence/${added.body.id}/withdraw`, { reason: "Wrong build" });
    expect(withdrawn.body).toMatchObject({ status: "withdrawn", withdrawn_reason: "Wrong build" });
    const listed = await send("GET", "/api/tasks/WEB-1/evidence");
    expect(listed.body.map((e: { status: string }) => e.status)).toEqual(["withdrawn"]);
  });
});
