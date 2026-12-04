// DOCS-1: /api/collections, validated against the shared shapes like the MCP tools.
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { ScaffoldError } from "@scaffold/platform-core";
import type { Env } from "../src/env.js";
import { openServer, type ServerScaffold } from "../src/modules.js";
import { registerApiRoutes } from "../src/routes/index.js";
import { validationError } from "../src/validation-error.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

let svc: ServerScaffold;
let app: Hono<Env>;
let drop: () => Promise<void>;

beforeEach(async () => {
  const db = await freshDatabase();
  drop = db.drop;
  svc = await openServer({ databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
  await svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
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

describe("/api/collections", () => {
  it("creates, lists, reads and updates collections", async () => {
    const created = await send("POST", "/api/collections", { key: "arch", name: "Architecture", space: "WEB" });
    expect(created).toMatchObject({ status: 201, body: { key: "arch", uri: "doc://arch/", space: "space://WEB" } });

    expect((await send("GET", "/api/collections")).body.map((c: { key: string }) => c.key)).toEqual(["arch"]);
    expect((await send("GET", "/api/collections/arch")).body).toEqual(created.body);

    const patched = await send("PATCH", "/api/collections/arch", { name: "System", description: "Overviews.", space: null, archived: true });
    expect(patched).toMatchObject({ status: 200, body: { key: "arch", name: "System", description: "Overviews.", space: null, archived: true } });
    expect((await send("GET", "/api/collections")).body).toEqual([]);
    expect((await send("GET", "/api/collections?include_archived=true")).body).toHaveLength(1);
  });

  it("puts a collection in a folder of its space and takes it out, and lists one space's collections (SCAFF-5)", async () => {
    await svc.services.spaces.createSpace({ name: "Mobile", key: "MOB" });
    await svc.services.folders.createFolder({ space: "WEB", name: "Design" });
    await send("POST", "/api/collections", { key: "arch", name: "Architecture", space: "WEB", folder: "Design" });
    await send("POST", "/api/collections", { key: "mob", name: "Mobile", space: "MOB" });
    expect((await send("GET", "/api/collections/arch")).body.folder).toBe("folder://WEB/Design");
    const web = await send("GET", "/api/collections?space=WEB");
    expect(web.body.map((c: { key: string; folder: string | null }) => [c.key, c.folder])).toEqual([["arch", "folder://WEB/Design"]]);
    expect((await send("GET", "/api/collections?space=NOPE")).status).toBe(404);

    expect((await send("PATCH", "/api/collections/arch", { folder: null })).body.folder).toBeNull();
    expect((await send("PATCH", "/api/collections/arch", { folder: "folder://WEB/Design" })).body.folder).toBe("folder://WEB/Design");
    const wrong = await send("PATCH", "/api/collections/mob", { folder: "folder://WEB/Design" });
    expect(wrong.status).toBe(400);
    expect(wrong.body.hint).toContain("MOB");
  });

  it("refuses invalid bodies, used keys and unknown collections", async () => {
    const bad = await send("POST", "/api/collections", { key: "x", name: "Too short" });
    expect(bad.status).toBe(400);
    expect(bad.body.details[0].path).toEqual(["key"]);
    await send("POST", "/api/collections", { key: "arch", name: "Architecture" });
    expect((await send("POST", "/api/collections", { key: "arch", name: "Again" })).status).toBe(409);
    expect((await send("PATCH", "/api/collections/nope", { name: "X" })).status).toBe(404);
  });
});
