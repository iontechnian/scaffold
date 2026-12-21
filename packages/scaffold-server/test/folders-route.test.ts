// Folder routes (TASKER-15): create a folder, move a list into it and out with PATCH /api/lists/:list.
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ZodError } from "zod";
import type { Env } from "../src/env.js";
import { openServer, type ServerScaffold } from "../src/modules.js";
import { registerFolderRoutes } from "../src/routes/folders.js";
import { registerListRoutes } from "../src/routes/lists.js";
import { validationError } from "../src/validation-error.js";
import { testDatabaseUrl } from "../../tasker-core/test/db.js";

let svc: ServerScaffold;
let app: Hono<Env>;

beforeEach(async () => {
  svc = await openServer({ databaseUrl: await testDatabaseUrl(), actor: { id: "elly", kind: "human" } });
  await svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
  app = new Hono<Env>();
  app.use(async (c, next) => {
    c.set("svc", svc);
    await next();
  });
  app.onError((err, c) => (err instanceof ZodError ? c.json(validationError(err), 400) : c.json({ error: String(err) }, 500)));
  registerListRoutes(app);
  registerFolderRoutes(app);
});

afterEach(() => svc.close());

const send = async (method: string, path: string, json: unknown) => {
  const res = await app.request(path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(json) });
  return { status: res.status, body: (await res.json()) as any };
};

describe("folder routes", () => {
  it("creates a folder, moves a list in and out, and archives the folder", async () => {
    const folder = await send("POST", "/api/spaces/WEB/folders", { name: "Releases" });
    expect(folder.status).toBe(201);
    expect(folder.body).toMatchObject({ space: "WEB", name: "Releases", lists: [] });

    const list = await send("POST", "/api/lists", { space: "WEB", name: "v1" });
    const into = await send("PATCH", `/api/lists/${list.body.id}`, { folder: folder.body.id });
    expect(into.status).toBe(200);
    expect(into.body.folder).toEqual({ id: folder.body.id, name: "Releases" });
    expect((await svc.services.spaces.getSpace("WEB")).folders![0]!.lists.map((l) => l.name)).toEqual(["v1"]);

    const out = await send("PATCH", `/api/lists/${list.body.id}`, { folder: null });
    expect(out.body.folder).toBeUndefined();

    const archived = await send("PATCH", "/api/spaces/WEB/folders/releases", { archived: true });
    expect(archived.body.archived).toBe(true);
  });

  it("lists archived folders and lists with ?archived=true (TASKER-44)", async () => {
    await send("POST", "/api/spaces/WEB/folders", { name: "Old" });
    await send("PATCH", "/api/spaces/WEB/folders/old", { archived: true });
    const list = await send("POST", "/api/lists", { space: "WEB", name: "Done things" });
    await send("PATCH", `/api/lists/${list.body.id}`, { archived: true });

    const get = async (path: string) => (await (await app.request(path)).json()) as any[];
    expect(await get("/api/spaces/WEB/folders")).toEqual([]);
    expect((await get("/api/spaces/WEB/folders?archived=true")).map((f) => [f.name, f.archived])).toEqual([["Old", true]]);
    expect((await get("/api/spaces/WEB/lists?archived=true")).map((l) => l.name)).toEqual(["Done things"]);
    expect((await get("/api/spaces/WEB/lists")).map((l) => l.name)).not.toContain("Done things");
    expect((await get("/api/spaces/WEB/folders?archived=false")).map((f) => f.name)).toEqual([]);
    expect((await app.request("/api/spaces/WEB/folders?archived=yes")).status).toBe(400);
  });

  it("refuses a body the shared shape rejects", async () => {
    const { status, body } = await send("POST", "/api/spaces/WEB/folders", { name: "" });
    expect(status).toBe(400);
    expect(body.details[0].path).toEqual(["name"]);
  });
});
