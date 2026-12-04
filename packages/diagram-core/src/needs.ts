import type { DiagramDocsPort } from "./services/diagram-docs.port.js";

/**
 * What Diagram takes from other modules (decisions.md D5), supplied by the composition with
 * `withNeeds(diagramModule, { ... })`. Optional, so `diagramModule` can still be loaded bare (its
 * doc kind works through Docs' needs either way); without `docs`, `applyOps` refuses to run.
 */
export interface DiagramNeeds {
  /** Reads and writes diagram docs' content (docs-core's `DocsContentPort`). */
  docs?: DiagramDocsPort;
}
