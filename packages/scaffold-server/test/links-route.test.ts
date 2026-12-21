// DIAG-6: GET /api/links describes links through the link registry, so the web app can title a diagram's links.
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { ScaffoldError } from "@scaffold/platform-core";
import type { Env } from "../src/env.js";
import { openServer, type ServerScaffold } from "../src/modules.js";
import { registerLinkRoutes } from "../src/routes/links.js";
import { validationError } from "../src/validation-error.js";
import { testDatabaseUrl } from "../../tasker-core/test/db.js";

let svc: ServerScaffold;
let app: Hono<Env>;

beforeEach(async () => {
  svc = await openServer({ databaseUrl: await testDatabaseUrl(), actor: { id: "elly", kind: "human" } });
  await svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
  await svc.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Build the API" }] });
  await svc.services.collections.createCollection({ key: "arch", name: "Architecture" });
  const content = JSON.stringify({ format: "scaffold-diagram", version: 1, nodes: [{ id: "api", label: "HTTP API" }] });
  await svc.services.docs.createDoc({ collection: "arch", title: "System", kind: "diagram", content });
  app = new Hono<Env>();
  app.use(async (c, next) => {
    c.set("svc", svc);
    await next();
  });
  // The same mappings as index.ts, reduced to their status codes.
  app.onError((err, c) => {
    if (err instanceof ZodError) return c.json(validationError(err), 400);
    if (err instanceof ScaffoldError) return c.json(err.toJSON(), 400);
    return c.json({ error: String(err) }, 500);
  });
  registerLinkRoutes(app);
});

afterEach(() => svc.close());

const get = async (...uris: string[]) => {
  const res = await app.request(`/api/links?${uris.map((u) => `uri=${encodeURIComponent(u)}`).join("&")}`);
  return { status: res.status, body: (await res.json()) as any };
};

describe("GET /api/links", () => {
  it("describes each link, keyed as given: tasks, diagram nodes, unchecked files and missing objects", async () => {
    const { status, body } = await get("task://WEB-1", "doc://arch/system#node=api", "doc://arch/system#node=gone", "file://packages/scaffold-web");
    expect(status).toBe(200);
    expect(body["task://WEB-1"]).toMatchObject({ exists: true, kind: "task", title: "Build the API" });
    expect(body["doc://arch/system#node=api"]).toMatchObject({ exists: true, kind: "diagram-node", title: "HTTP API" });
    expect(body["doc://arch/system#node=gone"]).toMatchObject({ exists: false, title: null });
    expect(body["file://packages/scaffold-web"]).toMatchObject({ checked: false, exists: null, kind: "file" });
  });

  it("refuses no links, and an unknown scheme with a hint", async () => {
    expect((await get()).status).toBe(400);
    const bad = await get("task://WEB-1", "nope://x");
    expect(bad.status).toBe(400);
    expect(bad.body.hint).toMatch(/Known schemes/);
  });
});
