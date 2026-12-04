import { applyDiagramOpsShape } from "@scaffold/diagram-core";
import type { App } from "../env.js";
import { body } from "./body.js";

/**
 * Diagram edits (docs/suite/diagram.md §3): `POST /api/diagrams/:doc/ops` with `{ ops, expected_version }`
 * applies the ops through `DiagramService.applyOps`, all or nothing, and returns the diagram after them
 * with its new version. `:doc` is the diagram doc's id (or its link, URL-encoded). A stale
 * `expected_version` is a 409; the web canvas then re-reads the diagram and sends its ops again.
 */
export function registerDiagramOpsRoutes(app: App) {
  app.post("/api/diagrams/:doc/ops", async (c) => c.json(await c.get("svc").services.diagrams.applyOps(await body(c, applyDiagramOpsShape, { doc: c.req.param("doc") }))));
}
