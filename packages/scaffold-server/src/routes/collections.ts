import { createCollectionShape, updateCollectionShape } from "@scaffold/docs-core";
import type { App } from "../env.js";
import { body } from "./body.js";

export function registerCollectionRoutes(app: App) {
  app.get("/api/collections", async (c) => c.json(await c.get("svc").services.collections.listCollections({ include_archived: c.req.query("include_archived") === "true" })));
  app.get("/api/collections/:key", async (c) => c.json(await c.get("svc").services.collections.getCollection(c.req.param("key"))));
  app.post("/api/collections", async (c) => c.json(await c.get("svc").services.collections.createCollection(await body(c, createCollectionShape)), 201));
  app.patch("/api/collections/:key", async (c) =>
    c.json(await c.get("svc").services.collections.updateCollection(await body(c, updateCollectionShape, { collection: c.req.param("key") }))),
  );
}
