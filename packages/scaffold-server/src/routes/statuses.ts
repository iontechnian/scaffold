import { createStatusShape, deleteStatusShape, reorderStatusesShape, updateStatusShape } from "@scaffold/tasker-core";
import type { App } from "../env.js";
import { body } from "./body.js";

// Space settings (TASKER-5). Web UI only for now: no MCP tools until there are roles (TASKER-11).
export function registerStatusRoutes(app: App) {
  app.post("/api/spaces/:space/statuses", async (c) =>
    c.json(await c.get("svc").services.statuses.createStatus(await body(c, createStatusShape, { space: c.req.param("space") })), 201),
  );
  app.put("/api/spaces/:space/statuses/order", async (c) =>
    c.json(await c.get("svc").services.statuses.reorderStatuses(await body(c, reorderStatusesShape, { space: c.req.param("space") }))),
  );
  app.patch("/api/spaces/:space/statuses/:status", async (c) =>
    c.json(await c.get("svc").services.statuses.updateStatus(await body(c, updateStatusShape, { space: c.req.param("space"), status: c.req.param("status") }))),
  );
  app.delete("/api/spaces/:space/statuses/:status", async (c) =>
    c.json(await c.get("svc").services.statuses.deleteStatus(await body(c, deleteStatusShape, { space: c.req.param("space"), status: c.req.param("status") }))),
  );
}
