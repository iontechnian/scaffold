/**
 * @scaffold/diagram-web: Diagram's React components (docs/suite/diagram.md §6), on React Flow.
 * The app imports its styles with `@import "@scaffold/diagram-web/diagram.css"`. One export line per unit.
 */
export { DiagramViewer, type DiagramViewerProps } from "./DiagramViewer.js";
export { DiagramCanvas, type DiagramCanvasProps } from "./DiagramCanvas.js";
export { DiagramEditor, type DiagramEditorHandle, type DiagramEditorProps } from "./DiagramEditor.js";
export { useDiagramEditor, SAVE_DELAY_MS, type DiagramEditing } from "./editor/useDiagramEditor.js";
export type { EditorState, Stored } from "./editor/editor-state.js";
export { Inspector } from "./inspector/Inspector.js";
export type { DiagramEnv, DiagramSaver, LinkInfo, LinkOption } from "./env.js";
export { sameSelection, type DiagramSelection } from "./selection.js";
export { usePlacedDiagram } from "./usePlacedDiagram.js";
export { toFlow } from "./flow/to-flow.js";
export { toFlowPosition } from "./flow/positions.js";
export { edgeSides } from "./flow/edge-sides.js";
export { needsPlacement } from "./flow/needs-placement.js";
export { fragmentOfSelection, selectionOfFragment } from "./fragment.js";
export type { DiagramDocument, DiagramOp } from "@scaffold/diagram-core";
export { DiagramEmbed, type DiagramEmbedProps } from "./embed/DiagramEmbed.js";
export { embedHeight } from "./embed/embed-size.js";
