import type { DiagramDocument } from "@scaffold/diagram-core";
import { nodeSize } from "@scaffold/diagram-core/layout/sizes";

/** The room the canvas keeps around a fitted diagram, in pixels (as `FocusOn` fits it). */
const FIT_PADDING = 40;
/** The fitted view's largest zoom (as `FocusOn` fits it). */
const FIT_MAX_ZOOM = 1.25;
/** An embed is never shorter than this, so a single row of nodes still has room for the controls. */
export const EMBED_MIN_HEIGHT = 180;
/** Nor taller than this, so a large diagram doesn't push the page's text away; it is zoomed out instead. */
export const EMBED_MAX_HEIGHT = 480;

/** The box around every placed node and group frame, in diagram coordinates, or null when nothing is placed. */
export function diagramBounds(doc: DiagramDocument): { x: number; y: number; w: number; h: number } | null {
  const boxes = [
    ...doc.nodes.flatMap((n) => {
      const at = doc.layout.nodes[n.id];
      return at ? [{ x: at.x, y: at.y, ...nodeSize(n, doc.layout) }] : [];
    }),
    ...doc.groups.flatMap((g) => {
      const at = doc.layout.groups[g.id];
      return at ? [at] : [];
    }),
  ];
  if (!boxes.length) return null;
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

/**
 * The height an embedded canvas `width` pixels wide needs to show the whole diagram as the canvas
 * fits it (zoomed to the width, at most 125%, with its padding), between the minimum and maximum.
 * A diagram taller than that is fitted smaller by the canvas.
 */
export function embedHeight(doc: DiagramDocument, width: number): number {
  const bounds = diagramBounds(doc);
  if (!bounds) return EMBED_MIN_HEIGHT;
  const zoom = Math.min(FIT_MAX_ZOOM, Math.max(0.1, (width - 2 * FIT_PADDING) / Math.max(bounds.w, 1)));
  const height = Math.round(bounds.h * zoom + 2 * FIT_PADDING);
  return Math.min(EMBED_MAX_HEIGHT, Math.max(EMBED_MIN_HEIGHT, height));
}
