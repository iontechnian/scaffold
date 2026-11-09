import { createViewShape, queryViewShape, updateViewShape } from "@scaffold/tasker-core";
import type { App } from "../env.js";
import { body } from "./body.js";

// Saved views (TASKER-6): shared by everyone on the instance; anyone can edit them.
export function registerViewRoutes(app: App) {
  app.get("/api/views", async (c) => c.json(await c.get("svc").listViews({ space: c.req.query("space") || undefined })));
  app.post("/api/views", async (c) => c.json(await c.get("svc").createView(await body(c, createViewShape)), 201));
  app.patch("/api/views/:view", async (c) => c.json(await c.get("svc").updateView(await body(c, updateViewShape, { view: c.req.param("view") }))));
  app.delete("/api/views/:view", async (c) => c.json(await c.get("svc").deleteView({ view: c.req.param("view") })));
  app.post("/api/views/:view/query", async (c) => c.json(await c.get("svc").queryView(await body(c, queryViewShape, { view: c.req.param("view") }))));
}
