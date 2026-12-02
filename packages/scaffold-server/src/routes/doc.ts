import { createDocShape, updateDocShape } from "@scaffold/docs-core";
import type { App } from "../env.js";
import { body } from "./body.js";

/**
 * Docs in a collection's tree. A doc is addressed by its collection and slug
 * (`/api/collections/arch/docs/overview`, as in `doc://arch/overview`) or by id (`/api/docs/doc_...`).
 */
export function registerDocRoutes(app: App) {
  app.get("/api/collections/:key/docs", async (c) =>
    c.json(await c.get("svc").services.docs.listTree({ collection: c.req.param("key"), include_archived: c.req.query("include_archived") === "true" })),
  );
  app.post("/api/collections/:key/docs", async (c) => c.json(await c.get("svc").services.docs.createDoc(await body(c, createDocShape, { collection: c.req.param("key") })), 201));
  // `:key` is a collection key or id, as on the routes above; the service resolves the slug within it.
  app.get("/api/collections/:key/docs/:slug", async (c) => c.json(await c.get("svc").services.docs.getDoc(c.req.param("slug"), c.req.param("key"))));
  app.patch("/api/collections/:key/docs/:slug", async (c) =>
    c.json(await c.get("svc").services.docs.updateDoc(await body(c, updateDocShape, { doc: c.req.param("slug") }), c.req.param("key"))),
  );
  app.get("/api/docs/:id", async (c) => c.json(await c.get("svc").services.docs.getDoc(c.req.param("id"))));
  app.patch("/api/docs/:id", async (c) => c.json(await c.get("svc").services.docs.updateDoc(await body(c, updateDocShape, { doc: c.req.param("id") }))));
}
