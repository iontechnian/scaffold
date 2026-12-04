import type { DiagramPoint } from "@scaffold/diagram-core";
import { createContext, useContext } from "react";

/**
 * What the canvas's nodes, frames and arrows can do while the diagram is being edited. Absent (null)
 * on the read-only canvas, so the same components draw both.
 */
export interface CanvasEditing {
  /** The node, group or arrow whose label is being edited in place, or null. */
  labelEditing: string | null;
  startLabelEdit(id: string): void;
  /** Ends in-place editing; a changed, non-blank label is saved (a blank one clears an arrow's). */
  finishLabelEdit(id: string, label: string | null): void;
  /** An arrow's waypoints after the person dragged, added or removed one; null straightens it. */
  setPoints(edgeId: string, points: DiagramPoint[] | null): void;
  /** A frame the person resized with its handles (its new size; the canvas knows where it is). */
  resized(groupId: string, size: { w: number; h: number }): void;
}

export const EditContext = createContext<CanvasEditing | null>(null);

export const useCanvasEditing = () => useContext(EditContext);
