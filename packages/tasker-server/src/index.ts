#!/usr/bin/env node
import { readFile, stat } from "node:fs/promises";
import { userInfo } from "node:os";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createMcpServer } from "@scaffold/tasker-mcp";
import { Hono, type Context } from "hono";
import { createMiddleware } from "hono/factory";
import { z, ZodError } from "zod";
import {
  TaskerError,
  TaskerService,
  addCommentShape,
  createListShape,
  createSpaceShape,
  createTasksShape,
  queryTasksShape,
  setDependencyShape,
  updateTaskShape,
  createViewShape,
  queryViewShape,
  updateViewShape,
  editChecklistShape,
  createFieldShape,
  updateFieldShape,
  updateSpaceShape,
  createStatusShape,
  updateStatusShape,
  reorderStatusesShape,
  deleteStatusShape,
} from "@scaffold/tasker-core";

const here = dirname(fileURLToPath(import.meta.url));
const WEB_DIST = resolve(process.env.TASKER_WEB_DIST ?? join(here, "..", "..", "tasker-web", "dist"));
const PORT = Number(process.env.TASKER_PORT ?? 4317);
const HOST = process.env.TASKER_HOST ?? "127.0.0.1";

const LOOPBACK = ["127.0.0.1", "localhost", "::1"].includes(HOST);
/**
 * token: every request needs `Authorization: Bearer <token>` (issue them with tasker-admin).
 * none:  single-user mode; everyone acts as TASKER_USER. Default only when bound to loopback.
 */
const AUTH = (process.env.TASKER_AUTH ?? (LOOPBACK ? "none" : "token")).toLowerCase();
if (AUTH !== "none" && AUTH !== "token") {
  console.error(`Invalid TASKER_AUTH "${AUTH}". Use "token" or "none".`);
  process.exit(1);
}

const userId = (process.env.TASKER_USER ?? userInfo().username).toLowerCase().replace(/[^a-z0-9._@-]+/g, "-");
// In token mode this base handle only authenticates; every request runs as the token's actor.
const svc = await TaskerService.open({ actor: { id: AUTH === "none" ? userId : "server", kind: "human" }, register: AUTH === "none" });

type Env = { Variables: { svc: TaskerService } };
const app = new Hono<Env>();

const STATUS: Record<string, 400 | 404 | 409> = { NOT_FOUND: 404, VALIDATION: 400, AMBIGUOUS: 400, CONFLICT: 409, BLOCKED: 409 };
app.onError((err, c) => {
  if (err instanceof TaskerError) return c.json(err.toJSON(), STATUS[err.code] ?? 400);
  if (err instanceof ZodError) return c.json({ error: "VALIDATION", message: "Invalid request body.", details: err.issues }, 400);
  console.error(err);
  return c.json({ error: "INTERNAL", message: err.message }, 500);
});

app.get("/healthz", (c) => c.json({ ok: true, auth: AUTH }));

/** Unauthenticated MCP agents in `none` mode identify themselves with an X-Tasker-Actor header. */
const anonymousAgents = new Map<string, TaskerService>();

const authenticate = createMiddleware<Env>(async (c, next) => {
  if (AUTH === "none") {
    if (c.req.path === "/mcp") {
      const id = c.req.header("x-tasker-actor")?.trim() || "agent";
      let agent = anonymousAgents.get(id);
      if (!agent) anonymousAgents.set(id, (agent = await svc.as({ id, kind: "agent" })));
      c.set("svc", agent);
    } else c.set("svc", svc);
    return next();
  }
  const match = /^Bearer\s+(\S+)$/i.exec(c.req.header("authorization") ?? "");
  const caller = match ? await svc.authenticate(match[1]!) : null;
  if (!caller) {
    return c.json(
      {
        error: "UNAUTHORIZED",
        message: match ? "Invalid or revoked access token." : "Missing access token.",
        hint: "Send `Authorization: Bearer <token>`. An admin issues tokens with: tasker-admin token create <user>",
      },
      401,
      { "WWW-Authenticate": 'Bearer realm="scaffold-tasker"' },
    );
  }
  c.set("svc", caller);
  return next();
});
app.use("/api/*", authenticate);
app.use("/mcp", authenticate);

// MCP over Streamable HTTP for agents on other machines. Stateless: one server per request,
// bound to the caller's identity, so personas (`actor`) and `via` work exactly as over stdio.
app.all("/mcp", async (c) => {
  const server = createMcpServer(c.get("svc"));
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  return transport.handleRequest(c.req.raw);
});

const body = async <S extends z.ZodRawShape>(c: Context, shape: S, extra: Record<string, unknown> = {}) =>
  z.object(shape).parse({ ...(await c.req.json().catch(() => ({}))), ...extra });

app.get("/api/overview", async (c) => c.json(await c.get("svc").getOverview()));
app.get("/api/spaces", async (c) => c.json(await c.get("svc").listSpaces({ include_archived: c.req.query("include_archived") === "true" })));
app.get("/api/spaces/:space", async (c) => c.json(await c.get("svc").getSpace(c.req.param("space"))));
app.post("/api/spaces", async (c) => c.json(await c.get("svc").createSpace(await body(c, createSpaceShape)), 201));
app.post("/api/lists", async (c) => c.json(await c.get("svc").createList(await body(c, createListShape)), 201));

// Space settings (TASKER-5). Web UI only for now: no MCP tools until there are roles (TASKER-11).
app.patch("/api/spaces/:space", async (c) => c.json(await c.get("svc").updateSpace(await body(c, updateSpaceShape, { space: c.req.param("space") }))));
app.post("/api/spaces/:space/statuses", async (c) =>
  c.json(await c.get("svc").createStatus(await body(c, createStatusShape, { space: c.req.param("space") })), 201),
);
app.put("/api/spaces/:space/statuses/order", async (c) =>
  c.json(await c.get("svc").reorderStatuses(await body(c, reorderStatusesShape, { space: c.req.param("space") }))),
);
app.patch("/api/spaces/:space/statuses/:status", async (c) =>
  c.json(await c.get("svc").updateStatus(await body(c, updateStatusShape, { space: c.req.param("space"), status: c.req.param("status") }))),
);
app.delete("/api/spaces/:space/statuses/:status", async (c) =>
  c.json(await c.get("svc").deleteStatus(await body(c, deleteStatusShape, { space: c.req.param("space"), status: c.req.param("status") }))),
);

app.post("/api/tasks/query", async (c) => c.json(await c.get("svc").queryTasks(await body(c, queryTasksShape))));
app.post("/api/tasks", async (c) => c.json(await c.get("svc").createTasks(await body(c, createTasksShape)), 201));
app.get("/api/tasks/:ref", async (c) => c.json(await c.get("svc").getTask({ task: c.req.param("ref"), comment_limit: 200, activity_limit: 100 })));
app.patch("/api/tasks/:ref", async (c) => c.json(await c.get("svc").updateTask(await body(c, updateTaskShape, { task: c.req.param("ref") }))));
app.post("/api/tasks/:ref/comments", async (c) => c.json(await c.get("svc").addComment(await body(c, addCommentShape, { task: c.req.param("ref") })), 201));
app.post("/api/tasks/:ref/dependencies", async (c) =>
  c.json(await c.get("svc").setDependency(await body(c, setDependencyShape, { task: c.req.param("ref") }))),
);

// Checklists (TASKER-13): one endpoint for every checklist operation (add/check/uncheck/remove/rename/move).
app.get("/api/tasks/:ref/checklist", async (c) => c.json((await c.get("svc").getTask({ task: c.req.param("ref"), comment_limit: 0, activity_limit: 0 })).checklist));
app.post("/api/tasks/:ref/checklist", async (c) =>
  c.json(await c.get("svc").editChecklist(await body(c, editChecklistShape, { task: c.req.param("ref") }))),
);

// Custom fields (TASKER-14). Values are set through PATCH /api/tasks/:ref (`fields`).
app.get("/api/spaces/:space/fields", async (c) =>
  c.json(await c.get("svc").listFields({ space: c.req.param("space"), include_archived: c.req.query("include_archived") === "true" })),
);
app.post("/api/spaces/:space/fields", async (c) => c.json(await c.get("svc").createField(await body(c, createFieldShape, { space: c.req.param("space") })), 201));
app.patch("/api/spaces/:space/fields/:field", async (c) =>
  c.json(await c.get("svc").updateField(await body(c, updateFieldShape, { space: c.req.param("space"), field: c.req.param("field") }))),
);

app.get("/api/activity", async (c) => {
  const q = c.req.query();
  return c.json(
    await c.get("svc").getActivity({
      task: q.task || undefined,
      space: q.space || undefined,
      actor: q.actor || undefined,
      since: q.since || undefined,
      limit: q.limit ? Number(q.limit) : undefined,
    }),
  );
});

// Saved views (TASKER-6): shared by everyone on the instance; anyone can edit them.
app.get("/api/views", async (c) => c.json(await c.get("svc").listViews({ space: c.req.query("space") || undefined })));
app.post("/api/views", async (c) => c.json(await c.get("svc").createView(await body(c, createViewShape)), 201));
app.patch("/api/views/:view", async (c) => c.json(await c.get("svc").updateView(await body(c, updateViewShape, { view: c.req.param("view") }))));
app.delete("/api/views/:view", async (c) => c.json(await c.get("svc").deleteView({ view: c.req.param("view") })));
app.post("/api/views/:view/query", async (c) => c.json(await c.get("svc").queryView(await body(c, queryViewShape, { view: c.req.param("view") }))));

// --- Static web UI (single-page app) ---------------------------------------
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json",
  ".woff2": "font/woff2",
};

async function sendFile(c: Context<Env>, path: string) {
  const data = await readFile(path);
  return c.body(data, 200, { "content-type": MIME[extname(path)] ?? "application/octet-stream" });
}

app.get("*", async (c) => {
  if (c.req.path.startsWith("/api/")) return c.json({ error: "NOT_FOUND", message: "Unknown API route." }, 404);
  const target = normalize(join(WEB_DIST, decodeURIComponent(c.req.path)));
  if (target.startsWith(WEB_DIST + sep)) {
    const info = await stat(target).catch(() => null);
    if (info?.isFile()) return sendFile(c, target);
  }
  const index = join(WEB_DIST, "index.html");
  if (await stat(index).catch(() => null)) return sendFile(c, index);
  return c.text("Web UI not built yet. Run: npm run build", 503);
});

const tokens = AUTH === "token" ? await svc.countTokens() : 0;
const server = serve({ fetch: app.fetch, port: PORT, hostname: HOST }, (info) => {
  const base = `http://${HOST === "0.0.0.0" || HOST === "::" ? "localhost" : HOST}:${info.port}`;
  console.log(`scaffold-tasker web UI: ${base}   MCP endpoint: ${base}/mcp`);
  console.log(`  auth: ${AUTH}${AUTH === "none" ? ` (acting as ${svc.actor.id})` : ` (${tokens} active token${tokens === 1 ? "" : "s"})`}   database: ${svc.location}`);
  if (AUTH === "none" && !LOOPBACK) console.warn("  WARNING: auth is disabled on a non-loopback address; anyone who can reach this port has full access.");
  if (AUTH === "token" && tokens === 0) console.log("  No access tokens yet. Create one with: tasker-admin token create <user>");
});

const shutdown = () => {
  server.close();
  svc.close().finally(() => process.exit(0));
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
