import type { DiagramDocument, DiagramOp } from "@scaffold/diagram-core";
import { selectionOf } from "../selection.js";
import type { CanvasEditing } from "./edit-context.js";
import type { Flow } from "./EditorCanvas.js";

/**
 * What the canvas's nodes, frames and arrows may do while editing (`EditContext`), as ops: a label
 * edited in place (a blank one keeps a node's or group's label and clears an arrow's), an arrow's
 * waypoints, a frame resized with its handles (where React Flow now has it, and its new size).
 */
export function canvasEditing(
  doc: DiagramDocument,
  labelEditing: string | null,
  setLabelEditing: (id: string | null) => void,
  run: (ops: DiagramOp[]) => void,
  flow: () => Flow | null,
): CanvasEditing {
  return {
    labelEditing,
    startLabelEdit: setLabelEditing,
    finishLabelEdit(id, label) {
      setLabelEditing(null);
      const what = selectionOf(doc, id);
      if (label === null || !what) return;
      const text = label.trim();
      if (what.kind === "edge") {
        const current = doc.edges.find((e) => e.id === id)?.label ?? "";
        if (text !== current) run([{ op: "update_edge", id, label: text || null }]);
        return;
      }
      const current = (what.kind === "node" ? doc.nodes : doc.groups).find((x) => x.id === id)?.label;
      if (text && text !== current) run([{ op: what.kind === "node" ? "update_node" : "update_group", id, label: text }]);
    },
    setPoints: (id, points) => run([{ op: "move", id, points }]),
    resized(id, size) {
      const at = framePosition(flow(), id);
      if (at) run([{ op: "move", id, ...at, ...size }]);
    },
  };
}

/** The absolute position of a frame on the canvas, as React Flow has it after a resize. */
function framePosition(flow: Flow | null, id: string): { x: number; y: number } | null {
  const at = flow?.getInternalNode(id)?.internals.positionAbsolute;
  return at ? { x: Math.round(at.x), y: Math.round(at.y) } : null;
}
