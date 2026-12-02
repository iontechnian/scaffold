import type { App } from "../env.js";
import { registerCollectionRoutes } from "./collections.js";
import { registerDocRoutes } from "./doc.js";

/** Docs' /api routes, one line per entity. Routes are thin: they validate input and call `c.get("svc")`. */
export function registerDocsRoutes(app: App) {
  registerCollectionRoutes(app);
  registerDocRoutes(app);
}
