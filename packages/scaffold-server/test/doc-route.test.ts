// DOCS-2: docs over HTTP, validated against the shared shapes like the MCP tools.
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

describe("docs routes", () => {
  it("deletes an archived doc by id, with ?expected_version, refusing a live one", async () => {
    const page = await send("POST", "/api/collections/arch/docs", { title: "Old notes" });
    expect((await send("DELETE", `/api/docs/${page.body.id}`)).status).toBe(400);
    await send("PATCH", `/api/docs/${page.body.id}`, { archived: true });
    expect((await send("DELETE", `/api/docs/${page.body.id}?expected_version=1`)).status).toBe(409);
    const done = await send("DELETE", `/api/docs/${page.body.id}?expected_version=2`);
    expect(done).toMatchObject({ status: 200, body: { deleted: { id: page.body.id, uri: "doc://arch/old-notes" }, descendants: [] } });
    expect((await send("GET", `/api/docs/${page.body.id}`)).status).toBe(404);
  });

  it("creates, nests, reads, edits and archives docs", async () => {
    const page = await send("POST", "/api/collections/arch/docs", { title: "Overview", content: "# Hi" });
    expect(page).toMatchObject({ status: 201, body: { uri: "doc://arch/overview", content: "# Hi", version: 1 } });
    expect((await send("POST", "/api/collections/arch/docs", { title: "API", parent: "overview" })).status).toBe(201);

    const tree = await send("GET", "/api/collections/arch/docs");
    expect(tree.body.docs).toMatchObject([{ slug: "overview", child_count: 1, children: [{ slug: "api" }] }]);
    expect((await send("GET", "/api/collections/arch/docs/overview")).body).toEqual(page.body);
    expect((await send("GET", `/api/docs/${page.body.id}`)).body).toEqual(page.body);
    const colId = (await send("GET", "/api/collections/arch")).body.id;
    expect((await send("GET", `/api/collections/${colId}/docs/overview`)).body).toEqual(page.body);
    expect((await send("GET", `/api/collections/${colId}/docs`)).body.docs).toHaveLength(1);

    const edited = await send("PATCH", "/api/collections/arch/docs/overview", { content: "# New", expected_version: 1 });
    expect(edited).toMatchObject({ status: 200, body: { content: "# New", version: 2 } });
    expect((await send("PATCH", `/api/docs/${page.body.id}`, { content: "# Old", expected_version: 1 })).status).toBe(409);
    expect((await send("PATCH", "/api/collections/arch/docs/api", { parent: null })).body.parent).toBeNull();
    await send("PATCH", `/api/docs/${page.body.id}`, { archived: true });
    expect((await send("GET", "/api/collections/arch/docs")).body.docs.map((d: { slug: string }) => d.slug)).toEqual(["api"]);
    expect((await send("GET", "/api/collections/arch/docs?include_archived=true")).body.docs).toHaveLength(2);
  });

  it("refuses invalid bodies, cycles and unknown docs", async () => {
    const bad = await send("POST", "/api/collections/arch/docs", { title: "" });
    expect(bad.status).toBe(400);
    expect(bad.body.details[0].path).toEqual(["title"]);
    await send("POST", "/api/collections/arch/docs", { title: "A" });
    await send("POST", "/api/collections/arch/docs", { title: "B", parent: "a" });
    expect((await send("PATCH", "/api/collections/arch/docs/a", { parent: "b" })).status).toBe(400);
    expect((await send("GET", "/api/collections/arch/docs/missing")).status).toBe(404);
    expect((await send("GET", "/api/collections/nope/docs")).status).toBe(404);
    expect((await send("GET", "/api/docs/doc_missing")).status).toBe(404);
    expect((await send("PATCH", "/api/collections/arch/docs/a", { position: 2 ** 31 })).status).toBe(400);
  });

  it("reads one section or the whole page, replaces a section, and searches (DOCS-5)", async () => {
    const created = await send("POST", "/api/collections/arch/docs", { title: "Guide", content: "# Guide\n\n## Install\n\nRun it.\n\n## Usage\n\nUse it.\n" });
    const section = await send("GET", "/api/collections/arch/docs/guide?section=usage");
    expect(section).toMatchObject({ status: 200, body: { section: { slug: "usage", content: "## Usage\n\nUse it.\n" } } });
    expect((await send("GET", `/api/docs/${created.body.id}?full=true`)).body.content).toContain("Run it.");
    expect((await send("GET", "/api/collections/arch/docs/guide?section=nope")).status).toBe(404);
    const edited = await send("PATCH", "/api/collections/arch/docs/guide", { section: "install", section_content: "## Install\n\nnpm ci", expected_version: 1 });
    expect(edited).toMatchObject({ status: 200, body: { version: 2 } });
    expect(edited.body.content).toContain("npm ci");
    const found = await send("GET", "/api/docs/search?q=NPM&collection=arch");
    expect(found).toMatchObject({ status: 200, body: { more: false, results: [{ uri: "doc://arch/guide", section: { slug: "install" } }] } });
    expect((await send("GET", "/api/docs/search?q=")).status).toBe(400);
    expect((await send("GET", "/api/docs/search?q=x&limit=500")).status).toBe(400);
  });
});
