import { createSpaceShape, updateSpaceShape } from "@scaffold/tasker-core";
import type { App } from "../env.js";
import { body } from "./body.js";

export function registerSpaceRoutes(app: App) {
  app.get("/api/spaces", async (c) => c.json(await c.get("svc").services.spaces.listSpaces({ include_archived: c.req.query("include_archived") === "true" })));
  app.get("/api/spaces/:space", async (c) => c.json(await c.get("svc").services.spaces.getSpace(c.req.param("space"))));
  app.post("/api/spaces", async (c) => c.json(await c.get("svc").services.spaces.createSpace(await body(c, createSpaceShape)), 201));
  // Space settings (TASKER-5). Web UI only for now: no MCP tools until there are roles (TASKER-11).
  app.patch("/api/spaces/:space", async (c) => c.json(await c.get("svc").services.spaces.updateSpace(await body(c, updateSpaceShape, { space: c.req.param("space") }))));
}
