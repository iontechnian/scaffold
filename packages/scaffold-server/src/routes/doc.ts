import { createDocShape, deleteDocShape, updateDocShape } from "@scaffold/docs-core";
import type { Context } from "hono";
import type { App } from "../env.js";
import { body } from "./body.js";
import { query } from "./query.js";

/**
 * Docs in a collection's tree. A doc is addressed by its collection and slug
 * (`/api/collections/arch/docs/overview`, as in `doc://arch/overview`) or by id (`/api/docs/doc_...`).
 * DELETE removes an archived doc and its subtree for good (admin only: FORBIDDEN, 403, for a member);
 * `?expected_version=N` guards it as on PATCH.
 */
export function registerDocRoutes(app: App) {
  app.get("/api/collections/:key/docs", async (c) =>
    c.json(await c.get("svc").services.docs.listTree({ collection: c.req.param("key"), include_archived: c.req.query("include_archived") === "true" })),
  );
  app.post("/api/collections/:key/docs", async (c) => c.json(await c.get("svc").services.docs.createDoc(await body(c, createDocShape, { collection: c.req.param("key") })), 201));
  // `:key` is a collection key or id, as on the routes above; the service resolves the slug within it.
  app.get("/api/collections/:key/docs/:slug", async (c) => c.json(await c.get("svc").services.docs.getDoc(c.req.param("slug"), c.req.param("key"), docView(c))));
  app.patch("/api/collections/:key/docs/:slug", async (c) =>
    c.json(await c.get("svc").services.docs.updateDoc(await body(c, updateDocShape, { doc: c.req.param("slug") }), c.req.param("key"))),
  );
  app.get("/api/docs/:id", async (c) => c.json(await c.get("svc").services.docs.getDoc(c.req.param("id"), undefined, docView(c))));
  app.patch("/api/docs/:id", async (c) => c.json(await c.get("svc").services.docs.updateDoc(await body(c, updateDocShape, { doc: c.req.param("id") }))));
  app.delete("/api/docs/:id", async (c) => c.json(await c.get("svc").services.docs.delete(query(c, deleteDocShape, { doc: c.req.param("id") }))));
}

/** `?section=<heading slug>` reads one section, `?full=true` the whole page, `?blocks=false` leaves blocks unresolved (get_doc's `section`, `full` and `blocks`). */
const docView = (c: Context) => ({ section: c.req.query("section") || undefined, full: c.req.query("full") === "true", ...(c.req.query("blocks") === "false" ? { blocks: false } : {}) });
