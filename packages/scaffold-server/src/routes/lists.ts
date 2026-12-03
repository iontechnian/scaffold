import { createListShape, updateListShape } from "@scaffold/tasker-core";
import type { App } from "../env.js";
import { body } from "./body.js";

export function registerListRoutes(app: App) {
  app.post("/api/lists", async (c) => c.json(await c.get("svc").services.lists.createList(await body(c, createListShape)), 201));
  app.patch("/api/lists/:list", async (c) => c.json(await c.get("svc").services.lists.updateList(await body(c, updateListShape, { list: c.req.param("list") }))));
}
