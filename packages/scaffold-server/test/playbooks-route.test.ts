// TASKER-22: playbooks over HTTP, for Space settings. Anyone signed in reads them and their history;
// PUT and DELETE are admin-only, so a member token gets 403 FORBIDDEN and nothing changes.
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ScaffoldError } from "@scaffold/platform-core";
import { ZodError } from "zod";
import { createAuthenticate } from "../src/auth.js";
import { ContentUrlSigner } from "../src/content-url-signer.js";
import type { Env } from "../src/env.js";
import { ERROR_STATUS } from "../src/error-status.js";
import { openServer, type ServerScaffold } from "../src/modules.js";
import { registerApiRoutes } from "../src/routes/index.js";
import { validationError } from "../src/validation-error.js";
import { freshDatabase, testDialect } from "../../tasker-core/test/db.js";

let dataDir: string | null = null;
beforeAll(() => {
  if (testDialect === "postgres") vi.stubEnv("SCAFFOLD_DATA_DIR", (dataDir = mkdtempSync(join(tmpdir(), "scaffold-playbooks-route-"))));
});
afterAll(() => {
  vi.unstubAllEnvs();
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
});

let svc: ServerScaffold;
let drop: () => Promise<void>;
let app: Hono<Env>;
let member: string;
let admin: string;

beforeEach(async () => {
  const db = await freshDatabase();
  drop = db.drop;
  svc = await openServer({ databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
  await svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
  app = new Hono<Env>();
  app.onError((err, c) =>
    err instanceof ScaffoldError ? c.json(err.toJSON(), ERROR_STATUS[err.code] ?? 400) : err instanceof ZodError ? c.json(validationError(err), 400) : c.json({ error: String(err) }, 500),
  );
  app.use("/api/*", createAuthenticate(svc, "token", new ContentUrlSigner(randomBytes(32))));
  registerApiRoutes(app);
  member = (await svc.services.tokens.createToken({ actor: "bob", role: "member" })).token;
  admin = (await svc.services.tokens.createToken({ actor: "carol", role: "admin" })).token;
});

afterEach(async () => {
  await svc.close();
  await drop();
});

const call = async (method: string, path: string, token: string, body?: unknown) => {
  const res = await app.request(path, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as any };
};

describe("playbook routes", () => {
  it("lets an admin edit a space's playbook, read its history and restore a version", async () => {
    const list = await call("GET", "/api/playbooks?space=web", member);
    expect(list.status).toBe(200);
    expect(list.body.space).toBe("WEB");
    expect(list.body.playbooks.map((p: any) => [p.name, p.source])).toEqual([
      ["plan", "builtin"],
      ["review", "builtin"],
    ]);

    expect((await call("PUT", "/api/playbooks/review", admin, { space: "WEB", body: "v1" })).body).toMatchObject({ source: "space", space: "WEB", body: "v1", updated_by: "carol" });
    await call("PUT", "/api/playbooks/review", admin, { space: "WEB", body: "v2" });

    const history = await call("GET", "/api/playbooks/review/history?space=WEB&limit=5", member);
    expect(history.status).toBe(200);
    expect(history.body.versions.map((v: any) => v.after)).toEqual(["v2", "v1"]);

    // Restoring is a PUT with an older version's text; get_task's process shows it.
    await call("PUT", "/api/playbooks/review", admin, { space: "WEB", body: history.body.versions[1].after });
    const task = (await svc.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Login page" }] })).created[0]!;
    expect((await svc.services.tasks.getTask({ task: task.ref })).process).toMatchObject({ review: "v1", source: "space" });

    const reset = await call("DELETE", "/api/playbooks/review?space=WEB", admin);
    expect(reset.status).toBe(200);
    expect(reset.body.source).toBe("builtin");
    expect((await call("GET", "/api/playbooks/review/history?space=WEB", admin)).body.versions[0].action).toBe("playbook_reset");
  });

  it("answers a member's PUT and DELETE with 403 FORBIDDEN and changes nothing", async () => {
    await call("PUT", "/api/playbooks/review", admin, { space: "WEB", body: "Admin rules." });

    const put = await call("PUT", "/api/playbooks/review", member, { space: "WEB", body: "Member rules." });
    expect(put.status).toBe(403);
    expect(put.body).toMatchObject({ error: "FORBIDDEN" });
    expect(put.body.hint).toContain("admin");
    expect((await call("DELETE", "/api/playbooks/review?space=WEB", member)).status).toBe(403);

    expect((await svc.services.playbooks.getPlaybook("review", "WEB")).body).toBe("Admin rules.");
  });

  it("refuses an unknown playbook name with the service's hint", async () => {
    const put = await call("PUT", "/api/playbooks/deploy", admin, { space: "WEB", body: "x" });
    expect(put.status).toBe(400);
    expect(put.body.hint).toContain("plan, review");
    expect((await call("GET", "/api/playbooks/deploy/history", admin)).status).toBe(400);
  });

  it("takes a name in any case, and checks the length of the trimmed body", async () => {
    expect((await call("PUT", "/api/playbooks/Review", admin, { space: "WEB", body: "Mixed case." })).body).toMatchObject({ name: "review", body: "Mixed case." });
    const padded = `  ${"x".repeat(20_000)}\n\n`;
    expect((await call("PUT", "/api/playbooks/review", admin, { space: "WEB", body: padded })).body).toMatchObject({ body: "x".repeat(20_000) });
    expect((await call("PUT", "/api/playbooks/review", admin, { space: "WEB", body: "x".repeat(20_001) })).status).toBe(400);
  });

  it("validates GET /api/playbooks' query", async () => {
    expect((await call("GET", "/api/playbooks", admin)).body.space).toBeNull();
    expect((await call("GET", "/api/playbooks?space=NOPE", admin)).status).toBe(404);
  });
});
