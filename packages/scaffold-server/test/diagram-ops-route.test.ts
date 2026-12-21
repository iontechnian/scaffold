// DIAG-7: POST /api/diagrams/:doc/ops applies the canvas's ops through DiagramService.applyOps.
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
let docId: string;

beforeEach(async () => {
  svc = await openServer({ databaseUrl: await testDatabaseUrl(), actor: { id: "elly", kind: "human" } });
  await svc.services.collections.createCollection({ key: "arch", name: "Architecture" });
  const content = JSON.stringify({ format: "scaffold-diagram", version: 1, nodes: [{ id: "api", label: "HTTP API" }], layout: { nodes: { api: { x: 0, y: 0 } } } });
  docId = (await svc.services.docs.createDoc({ collection: "arch", title: "System", kind: "diagram", content })).id;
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

const post = async (doc: string, body: unknown) => {
  const res = await app.request(`/api/diagrams/${encodeURIComponent(doc)}/ops`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as any };
};

describe("POST /api/diagrams/:doc/ops", () => {
  it("applies the ops and returns the diagram with its new version, new nodes placed", async () => {
    const { status, body } = await post(docId, {
      expected_version: 1,
      ops: [
        { op: "add_node", id: "db", label: "Database" },
        { op: "add_edge", id: "api-db", from: "api", to: "db" },
        { op: "move", id: "api", x: 40, y: 20 },
      ],
    });
    expect(status).toBe(200);
    expect(body).toMatchObject({ version: 2, changed: true, summary: expect.stringContaining("Database") });
    expect(body.document.layout.nodes.api).toEqual({ x: 40, y: 20 });
    expect(body.document.layout.nodes.db).toBeDefined();
  });

  it("refuses a stale version with 409, and bad ops with 400, applying nothing", async () => {
    await post(docId, { ops: [{ op: "update_node", id: "api", label: "API" }] });
    const stale = await post(docId, { expected_version: 1, ops: [{ op: "remove_node", id: "api" }] });
    expect(stale.status).toBe(409);
    expect(stale.body.error).toBe("CONFLICT");
    const bad = await post(docId, { ops: [{ op: "update_node", id: "ghost", label: "x" }] });
    expect(bad.status).toBe(404);
    expect((await post(docId, { ops: [] })).status).toBe(400);
    const doc = (await svc.services.docs.getDoc(docId, undefined, { full: true })) as any;
    expect(doc.version).toBe(2);
    expect(doc.document.nodes).toEqual([{ id: "api", label: "API" }]);
  });

  it("takes the diagram by its link too", async () => {
    const { status, body } = await post("doc://arch/system", { ops: [{ op: "update_node", id: "api", kind: "service" }] });
    expect(status).toBe(200);
    expect(body.uri).toBe("doc://arch/system");
  });
});
