// GET /api/activity validates its query against getActivityShape, like the get_activity tool.
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ZodError } from "zod";
import type { Env } from "../src/env.js";
import { openServer, type ServerScaffold } from "../src/modules.js";
import { registerActivityRoutes } from "../src/routes/activity.js";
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
  // The same mapping as index.ts.
  app.onError((err, c) => (err instanceof ZodError ? c.json(validationError(err), 400) : c.json({ error: String(err) }, 500)));
  registerActivityRoutes(app);
});

afterEach(() => svc.close());

const get = async (query: string) => {
  const res = await app.request(`/api/activity?${query}`);
  return { status: res.status, body: (await res.json()) as any };
};

describe("GET /api/activity", () => {
  it("filters by subject", async () => {
    const { status, body } = await get(`subject=${encodeURIComponent("space://")}`);
    expect(status).toBe(200);
    expect(body.entries.map((e: { action: string }) => e.action)).toEqual(["space_created"]);
  });

  it("refuses a subject or limit the shared shape rejects", async () => {
    for (const [query, field] of [
      [`subject=${encodeURIComponent("DOC://arch/")}`, "subject"],
      ["subject=not-a-uri", "subject"],
      ["limit=abc", "limit"],
      ["limit=0", "limit"],
    ] as const) {
      const { status, body } = await get(query);
      expect(status, query).toBe(400);
      expect(body.details[0].path, query).toEqual([field]);
      // Names the query parameter; it isn't a request body.
      expect(body.message, query).toMatch(new RegExp(`^Invalid request\\. ${field}: `));
    }
  });
});
