import { createDiagramShape } from "@scaffold/diagram-core";
import type { App } from "../env.js";
import { body } from "./body.js";

/**
 * Creating a diagram (docs/suite/diagram.md §5, docs.md §10.4): `POST /api/diagrams` with
 * `create_diagram`'s fields, through `DiagramService.createDiagram` given Docs' scoped doc service.
 * With `page` the diagram is the page's own and its embed is appended to the page; the answer carries
 * `owner`, `embed` and `page_version` (the web editor's Insert > Diagram).
 */
export function registerDiagramCreateRoutes(app: App) {
  app.post("/api/diagrams", async (c) => {
    const svc = c.get("svc");
    return c.json(await svc.services.diagrams.createDiagram(await body(c, createDiagramShape), svc.services.docs), 201);
  });
}
