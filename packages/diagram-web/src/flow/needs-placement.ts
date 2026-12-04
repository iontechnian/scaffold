import type { DiagramDocument } from "@scaffold/diagram-core";

/** Whether some node or group has no position yet, so the canvas has to place it (`placeNew`) before drawing. */
export function needsPlacement(doc: DiagramDocument): boolean {
  return doc.nodes.some((n) => !doc.layout.nodes[n.id]) || doc.groups.some((g) => !doc.layout.groups[g.id]);
}
