/**
 * @scaffold/diagram-core: Diagram as a scaffold module (docs/suite/diagram.md). One export line per unit.
 */
export { diagramModule } from "./module.js";
export { diagramDocKinds, diagramKind } from "./kind.js";
export { diagramFragments } from "./links/diagram-fragments.js";
export * from "./model/index.js";
export type { DiagramNeeds } from "./needs.js";
export { createDiagramServices, type DiagramServices } from "./container.js";
export * from "./ops/index.js";
export { DiagramService, type DiagramEditDTO } from "./services/diagram.service.js";
export type { DiagramDocRow, DiagramDocsPort } from "./services/diagram-docs.port.js";
export * from "./layout/index.js";
