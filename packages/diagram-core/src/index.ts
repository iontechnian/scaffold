/**
 * @scaffold/diagram-core: Diagram as a scaffold module (docs/suite/diagram.md). One export line per unit.
 */
export { diagramModule } from "./module.js";
export { diagramDocKinds, diagramKind } from "./kind.js";
export { BLOCK_OUTLINE_CHARS, diagramBlockKind, diagramBlockKinds } from "./block.js";
export { diagramFragments } from "./links/diagram-fragments.js";
export * from "./model/index.js";
export type { DiagramNeeds } from "./needs.js";
export { createDiagramServices, type DiagramServices } from "./container.js";
export * from "./ops/index.js";
export { DiagramService, type DiagramCreatedDTO, type DiagramEditDTO, type DiagramJsonDTO, type DiagramNodeJsonDTO, type NewDiagramContent } from "./services/diagram.service.js";
export type { DiagramDocRow, DiagramDocsPort } from "./services/diagram-docs.port.js";
export type { DiagramDocCreateInput, DiagramDocCreator, DiagramOwnedCreateInput } from "./services/diagram-doc-creator.port.js";
export * from "./layout/index.js";
export { diagramOutline, firstSentence, nodeOutline, type OutlineHeader, type OutlineLink, type OutlineLinks } from "./text/outline.js";
export { describeDiagramLinks, diagramLinks } from "./text/diagram-links.js";
export { diagramJson, type DiagramJson } from "./text/diagram-json.js";
export { normalizeOpLinks } from "./services/op-links.js";
export { normalizeDiagramLinks } from "./services/document-links.js";
export { stableLinks, type LinkList } from "./services/stable-links.js";
export * from "./services/diagram.shapes.js";
export { importMermaid, MAX_MERMAID, type MermaidImport } from "./text/mermaid.import.js";
export { diagramMermaid } from "./text/mermaid.export.js";
