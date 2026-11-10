import { createFieldShape, updateFieldShape } from "@scaffold/tasker-core";
import type { App } from "../env.js";
import { body } from "./body.js";

// Custom fields (TASKER-14). Values are set through PATCH /api/tasks/:ref (`fields`).
export function registerCustomFieldRoutes(app: App) {
  app.get("/api/spaces/:space/fields", async (c) =>
    c.json(await c.get("svc").services.fields.listFields({ space: c.req.param("space"), include_archived: c.req.query("include_archived") === "true" })),
  );
  app.post("/api/spaces/:space/fields", async (c) => c.json(await c.get("svc").services.fields.createField(await body(c, createFieldShape, { space: c.req.param("space") })), 201));
  app.patch("/api/spaces/:space/fields/:field", async (c) =>
    c.json(await c.get("svc").services.fields.updateField(await body(c, updateFieldShape, { space: c.req.param("space"), field: c.req.param("field") }))),
  );
}
