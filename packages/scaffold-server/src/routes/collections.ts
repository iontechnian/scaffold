import { createCollectionShape, listCollectionsShape, updateCollectionShape } from "@scaffold/docs-core";
import type { App } from "../env.js";
import { body } from "./body.js";
import { query } from "./query.js";

export function registerCollectionRoutes(app: App) {
  // `?space=WEB` lists one space's collections (the sidebar's space tree); `?include_archived=true` adds archived ones.
  app.get("/api/collections", async (c) => c.json(await c.get("svc").services.collections.listCollections(query(c, listCollectionsShape))));
  app.get("/api/collections/:key", async (c) => c.json(await c.get("svc").services.collections.getCollection(c.req.param("key"))));
  app.post("/api/collections", async (c) => c.json(await c.get("svc").services.collections.createCollection(await body(c, createCollectionShape)), 201));
  app.patch("/api/collections/:key", async (c) =>
    c.json(await c.get("svc").services.collections.updateCollection(await body(c, updateCollectionShape, { collection: c.req.param("key") }))),
  );
}
