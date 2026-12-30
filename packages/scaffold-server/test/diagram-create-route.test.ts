// DOCS-18: POST /api/diagrams creates a diagram, standalone or owned by a page (docs.md §10.4).
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { ScaffoldError } from "@scaffold/platform-core";
import type { Env } from "../src/env.js";
import { ERROR_STATUS } from "../src/error-status.js";
import { openServer, type ServerScaffold } from "../src/modules.js";
import { registerDiagramRoutes } from "../src/routes/diagram.js";
import { validationError } from "../src/validation-error.js";
import { testDatabaseUrl } from "../../tasker-core/test/db.js";

let svc: ServerScaffold;
let app: Hono<Env>;

beforeEach(async () => {
  svc = await openServer({ databaseUrl: await testDatabaseUrl(), actor: { id: "elly", kind: "human" } });
  await svc.services.collections.createCollection({ key: "arch", name: "Architecture" });
  await svc.services.docs.createDoc({ collection: "arch", title: "Auth design", content: "# Auth design" });
  app = new Hono<Env>();
  app.use(async (c, next) => {
    c.set("svc", svc);
    await next();
  });
  // The same mappings as index.ts.
  app.onError((err, c) => {
    if (err instanceof ZodError) return c.json(validationError(err), 400);
    if (err instanceof ScaffoldError) return c.json(err.toJSON(), ERROR_STATUS[err.code]);
    return c.json({ error: String(err) }, 500);
  });
  registerDiagramRoutes(app);
});

afterEach(() => svc.close());

const post = async (body: unknown) => {
  const res = await app.request("/api/diagrams", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as any };
};

describe("POST /api/diagrams", () => {
  it("creates a diagram for a page: owned, its embed appended, the owner in the answer", async () => {
    const { status, body } = await post({ page: "doc://arch/auth-design", title: "Token flow", expected_version: 1, nodes: [{ id: "api", label: "API" }] });
    expect(status).toBe(201);
    expect(body).toMatchObject({ uri: "doc://arch/auth-design-token-flow", owner: "doc://arch/auth-design", embedded: true, page_version: 2 });
    const page = await svc.services.docs.getDoc("doc://arch/auth-design");
    expect(page.content).toContain(body.embed);
    expect(page.blocks).toEqual([expect.objectContaining({ kind: "diagram", owned: true, nodes: 1 })]);
    expect((await svc.services.docs.getDoc(body.uri)).owner).toBe("doc://arch/auth-design");
  });

  it("creates a standalone diagram with owner null, and refuses a stale page version with 409", async () => {
    const standalone = await post({ collection: "arch", title: "System" });
    expect(standalone).toMatchObject({ status: 201, body: { uri: "doc://arch/system", owner: null } });
    const stale = await post({ page: "doc://arch/auth-design", title: "Late", expected_version: 7 });
    expect(stale.status).toBe(409);
    const both = await post({ page: "doc://arch/auth-design", collection: "arch", title: "Both" });
    expect(both.status).toBe(400);
  });
});
