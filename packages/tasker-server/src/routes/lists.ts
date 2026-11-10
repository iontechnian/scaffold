import { createListShape } from "@scaffold/tasker-core";
import type { App } from "../env.js";
import { body } from "./body.js";

export function registerListRoutes(app: App) {
  app.post("/api/lists", async (c) => c.json(await c.get("svc").services.lists.createList(await body(c, createListShape)), 201));
}
