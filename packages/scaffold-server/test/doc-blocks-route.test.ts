// DOCS-19: POST /api/docs/blocks/resolve resolves block text or a page's blocks as the caller (docs.md §10.5).
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { ScaffoldError } from "@scaffold/platform-core";
import type { Env } from "../src/env.js";
import { ERROR_STATUS } from "../src/error-status.js";
import { openServer, type ServerScaffold } from "../src/modules.js";
import { registerDocsRoutes } from "../src/routes/docs.js";
import { validationError } from "../src/validation-error.js";
import { testDatabaseUrl } from "../../tasker-core/test/db.js";

let svc: ServerScaffold;
let bob: ServerScaffold;
let app: Hono<Env>;

beforeEach(async () => {
  svc = await openServer({ databaseUrl: await testDatabaseUrl(), actor: { id: "elly", kind: "human" } });
  const s = svc.services;
  await s.spaces.createSpace({ name: "Website", key: "WEB" });
  await s.taskWrites.createTasks({ tasks: [{ title: "Login page", assignees: ["elly"] }, { title: "Signup page", assignees: ["bob"] }] });
  await s.collections.createCollection({ key: "arch", name: "Architecture" });
  await s.docs.createDoc({ collection: "arch", title: "Plan", content: "# Plan\n\n```tasks\nassignee: me\nid: mine\n```\n" });
  bob = (await svc.authenticate((await s.tokens.createToken({ actor: "bob", kind: "human", role: "member" })).token))!;
  app = new Hono<Env>();
  app.use(async (c, next) => {
    c.set("svc", c.req.header("x-as") === "bob" ? bob : svc);
    await next();
  });
  // The same mappings as index.ts.
  app.onError((err, c) => {
    if (err instanceof ZodError) return c.json(validationError(err), 400);
    if (err instanceof ScaffoldError) return c.json(err.toJSON(), ERROR_STATUS[err.code]);
    return c.json({ error: String(err) }, 500);
  });
  registerDocsRoutes(app);
});

afterEach(() => svc.close());

const post = async (body: unknown, as?: string) => {
  const res = await app.request("/api/docs/blocks/resolve", { method: "POST", headers: { "content-type": "application/json", ...(as ? { "x-as": as } : {}) }, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as any };
};

describe("POST /api/docs/blocks/resolve", () => {
  it("resolves a page's stored blocks as the caller", async () => {
    const own = await post({ page: "doc://arch/plan" });
    expect(own.status).toBe(200);
    expect(own.body.page).toBe("doc://arch/plan");
    expect(own.body.blocks).toEqual([
      expect.objectContaining({ id: "mine", kind: "tasks", section: "plan", total: 1, tasks: [expect.objectContaining({ ref: "WEB-1", assignees: ["elly"] })] }),
    ]);
    const bobs = await post({ page: "doc://arch/plan" }, "bob");
    expect(bobs.body.blocks[0]).toMatchObject({ total: 1, tasks: [{ ref: "WEB-2" }] });
  });

  it("resolves unsaved block text, each in order, errors in place", async () => {
    const { status, body } = await post({ blocks: [{ kind: "tasks", source: "```tasks\nids: [WEB-2, WEB-9]\n```" }, { kind: "tasks", source: "```tasks\nspace: NOPE\n```" }] });
    expect(status).toBe(200);
    expect(body.blocks[0]).toMatchObject({ kind: "tasks", total: 1, missing: ["WEB-9"], tasks: [{ ref: "WEB-2", title: "Signup page" }] });
    expect(body.blocks[1]).toMatchObject({ kind: "tasks", error: { code: "NOT_FOUND" } });
  });

  it("refuses a body without blocks or page, and a page that isn't markdown", async () => {
    expect((await post({})).status).toBe(400);
    expect((await post({ blocks: [] })).status).toBe(400);
    expect((await post({ page: "doc://arch/nope" })).status).toBe(404);
  });
});
