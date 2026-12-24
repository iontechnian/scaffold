// TASKER-11 (decisions.md D48): roles over HTTP. A member token gets 403 FORBIDDEN, with a hint,
// from an admin-only route; an admin token gets through, and a request with no
// credential gets a 401, never the base handle's admin (D87: there is no `none` mode).
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ScaffoldError } from "@scaffold/platform-core";
import { createAuthenticate } from "../src/auth.js";
import { ContentUrlSigner } from "../src/content-url-signer.js";
import type { Env } from "../src/env.js";
import { ERROR_STATUS } from "../src/error-status.js";
import { openServer, type ServerScaffold } from "../src/modules.js";
import { registerApiRoutes } from "../src/routes/index.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

let dataDir: string | null = null;
beforeAll(() => {
  vi.stubEnv("SCAFFOLD_DATA_DIR", (dataDir = mkdtempSync(join(tmpdir(), "scaffold-roles-route-"))));
});
afterAll(() => {
  vi.unstubAllEnvs();
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
});

let svc: ServerScaffold;
let drop: () => Promise<void>;

beforeEach(async () => {
  const db = await freshDatabase();
  drop = db.drop;
  svc = await openServer({ databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
  await svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
  await svc.services.statuses.createStatus({ space: "WEB", name: "Blocked", category: "in_progress" });
});

afterEach(async () => {
  await svc.close();
  await drop();
});

const appWith = () => {
  const app = new Hono<Env>();
  app.onError((err, c) => (err instanceof ScaffoldError ? c.json(err.toJSON(), ERROR_STATUS[err.code] ?? 400) : c.json({ error: String(err) }, 500)));
  app.use("/api/*", createAuthenticate(svc, new ContentUrlSigner(randomBytes(32))));
  registerApiRoutes(app);
  return app;
};

const call = async (app: Hono<Env>, method: string, path: string, token?: string, body?: unknown) => {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as any };
};

describe("roles over HTTP", () => {
  it("answers a member's admin-only request with 403 FORBIDDEN and a hint, and lets an admin through", async () => {
    const app = appWith();
    const member = (await svc.services.tokens.createToken({ actor: "bob", role: "member" })).token;
    const admin = (await svc.services.tokens.createToken({ actor: "carol", role: "admin" })).token;

    const refused = await call(app, "DELETE", "/api/spaces/WEB/statuses/Blocked", member, {});
    expect(refused.status).toBe(403);
    expect(refused.body).toMatchObject({ error: "FORBIDDEN" });
    expect(refused.body.hint).toContain("admin");
    expect((await call(app, "PATCH", "/api/spaces/WEB", member, { archived: true })).status).toBe(403);
    expect((await call(app, "PUT", "/api/spaces/WEB/process", member, { name: "evidence_required_for_review", value: true })).status).toBe(403);

    // Everything else still works for the member.
    expect((await call(app, "PATCH", "/api/spaces/WEB", member, { description: "The site" })).status).toBe(200);
    const overview = await call(app, "GET", "/api/overview", member);
    expect(overview.body.you).toMatchObject({ id: "bob", role: "member" });

    expect((await call(app, "DELETE", "/api/spaces/WEB/statuses/Blocked", admin, {})).status).toBe(200);
    expect((await call(app, "GET", "/api/overview", admin)).body.you).toMatchObject({ id: "carol", role: "admin" });
  });

  it("never acts as the base handle's admin for a request without a credential", async () => {
    const app = appWith();
    const refused = await call(app, "DELETE", "/api/spaces/WEB/statuses/Blocked", undefined, {});
    expect(refused.status).toBe(401);
    expect(refused.body).toMatchObject({ error: "UNAUTHORIZED" });
    expect((await call(app, "GET", "/api/overview")).status).toBe(401);
    // The status is still there for an admin to delete.
    const admin = (await svc.services.tokens.createToken({ actor: "carol", role: "admin" })).token;
    expect((await call(app, "DELETE", "/api/spaces/WEB/statuses/Blocked", admin, {})).status).toBe(200);
  });
});
