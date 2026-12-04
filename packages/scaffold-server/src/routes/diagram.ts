import type { App } from "../env.js";
import { registerDiagramOpsRoutes } from "./diagram-ops.js";

/** Diagram's /api routes, one line per entity. Routes are thin: they validate input and call `c.get("svc")`. */
export function registerDiagramRoutes(app: App) {
  registerDiagramOpsRoutes(app);
}
