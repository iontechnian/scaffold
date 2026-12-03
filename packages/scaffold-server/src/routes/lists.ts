import { createListShape, listListsShape, updateListShape } from "@scaffold/tasker-core";
import type { App } from "../env.js";
import { body } from "./body.js";
import { query } from "./query.js";

export function registerListRoutes(app: App) {
  // ?archived=true: the archived lists, for the sidebar's "Archived" view (TASKER-44).
  app.get("/api/spaces/:space/lists", async (c) => c.json(await c.get("svc").services.lists.listLists(query(c, listListsShape, { space: c.req.param("space") }))));
  app.post("/api/lists", async (c) => c.json(await c.get("svc").services.lists.createList(await body(c, createListShape)), 201));
  app.patch("/api/lists/:list", async (c) => c.json(await c.get("svc").services.lists.updateList(await body(c, updateListShape, { list: c.req.param("list") }))));
}
