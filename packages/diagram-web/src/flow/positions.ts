import type { DiagramPoint } from "@scaffold/diagram-core";

/**
 * The one place diagram coordinates become React Flow's. A diagram's layout stores absolute top-left
 * corners, for a node in a group too (decisions.md D52 (1)); React Flow places a child node relative
 * to its parent's top-left corner. `parentAt` is the absolute corner of the frame the node is drawn
 * in, or undefined when it has none.
 */
export function toFlowPosition(at: DiagramPoint, parentAt: DiagramPoint | undefined): DiagramPoint {
  return parentAt ? { x: at.x - parentAt.x, y: at.y - parentAt.y } : { x: at.x, y: at.y };
}
