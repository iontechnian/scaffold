import type { DiagramDocument } from "@scaffold/diagram-core";
import { nodeSize } from "@scaffold/diagram-core/layout/sizes";

/** A box in absolute diagram coordinates (D52 (1)). */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A node's box as drawn, or null while it has no position. */
export function nodeBox(doc: DiagramDocument, id: string): Rect | null {
  const node = doc.nodes.find((n) => n.id === id);
  const at = doc.layout.nodes[id];
  if (!node || !at) return null;
  return { x: at.x, y: at.y, ...nodeSize(node, doc.layout) };
}

export const centre = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const inside = (p: { x: number; y: number }, r: Rect) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

/** The group and every group inside it, at any depth. */
export function groupAndDescendants(doc: DiagramDocument, id: string): Set<string> {
  const out = new Set([id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const g of doc.groups) if (g.parent && out.has(g.parent) && !out.has(g.id)) (out.add(g.id), (grew = true));
  }
  return out;
}

/**
 * The innermost group frame a point is in (the smallest that holds it), leaving out `exclude` (a
 * frame being dragged, and the groups inside it); undefined on the bare canvas.
 */
export function frameAt(doc: DiagramDocument, p: { x: number; y: number }, exclude: ReadonlySet<string> = new Set()): string | undefined {
  let best: { id: string; area: number } | undefined;
  for (const g of doc.groups) {
    const r = doc.layout.groups[g.id];
    if (!r || exclude.has(g.id) || !inside(p, r)) continue;
    if (!best || r.w * r.h < best.area) best = { id: g.id, area: r.w * r.h };
  }
  return best?.id;
}

/** The smallest box holding all of these. */
export function union(rects: readonly Rect[]): Rect | null {
  if (!rects.length) return null;
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  return { x, y, w: Math.max(...rects.map((r) => r.x + r.w)) - x, h: Math.max(...rects.map((r) => r.y + r.h)) - y };
}

/** Snaps a coordinate to the canvas's 10-unit grid. */
export const snap = (v: number) => Math.round(v / 10) * 10;
