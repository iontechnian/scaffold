import type { DiagramDocument, DiagramOp } from "@scaffold/diagram-core";
import { applyOps } from "@scaffold/diagram-core/ops";
import { growFrames } from "./frame-fit.js";
import { centre, frameAt, groupAndDescendants, nodeBox } from "./geometry.js";

/** Where something was dropped: its id and its new absolute top-left corner. */
export interface Dropped {
  id: string;
  x: number;
  y: number;
}

/**
 * The ops for nodes and frames the person dragged (or nudged with the arrow keys) to new positions
 * (diagram.md §6): a frame takes everything inside it along (layout stores absolute positions,
 * D52 (1)); a node dropped into a frame joins that group, and one dragged out of every frame leaves
 * its group; a frame dropped into another becomes part of it; frames grow to hold what is dropped
 * in them. Something inside a frame that is also being moved goes with the frame.
 */
export function dropOps(doc: DiagramDocument, dropped: readonly Dropped[]): DiagramOp[] {
  const ops: DiagramOp[] = [];
  const isGroup = (id: string) => doc.groups.some((g) => g.id === id);
  const carried = new Set<string>();
  for (const d of dropped) if (isGroup(d.id)) for (const g of groupAndDescendants(doc, d.id)) carried.add(g);

  for (const d of dropped.filter((x) => isGroup(x.id))) {
    const frame = doc.layout.groups[d.id];
    if (!frame || (d.x === frame.x && d.y === frame.y)) continue;
    const dx = d.x - frame.x;
    const dy = d.y - frame.y;
    const inner = groupAndDescendants(doc, d.id);
    // A frame inside another dragged frame is carried by it; don't move it twice.
    if (dropped.some((o) => o.id !== d.id && isGroup(o.id) && groupAndDescendants(doc, o.id).has(d.id))) continue;
    for (const g of inner) {
      const at = doc.layout.groups[g];
      if (at) ops.push({ op: "move", id: g, x: at.x + dx, y: at.y + dy });
    }
    for (const n of doc.nodes) {
      const at = doc.layout.nodes[n.id];
      if (at && n.group && inner.has(n.group)) ops.push({ op: "move", id: n.id, x: at.x + dx, y: at.y + dy });
    }
  }
  for (const d of dropped.filter((x) => !isGroup(x.id))) {
    const node = doc.nodes.find((n) => n.id === d.id);
    if (!node || (node.group && carried.has(node.group))) continue;
    const at = doc.layout.nodes[d.id];
    if (!at || at.x !== d.x || at.y !== d.y) ops.push({ op: "move", id: d.id, x: d.x, y: d.y });
  }
  if (!ops.length) return [];

  // Group membership, judged on the document as moved.
  const moved = applied(doc, ops);
  const grow = new Set<string>();
  for (const d of dropped) {
    if (isGroup(d.id)) {
      const frame = moved.layout.groups[d.id];
      const group = moved.groups.find((g) => g.id === d.id)!;
      if (!frame || (group.parent && carried.has(group.parent) && group.parent !== d.id)) continue;
      const parent = frameAt(moved, centre(frame), groupAndDescendants(moved, d.id));
      if (parent !== group.parent) ops.push({ op: "update_group", id: d.id, parent: parent ?? null });
      if (parent) grow.add(parent);
      continue;
    }
    const node = moved.nodes.find((n) => n.id === d.id);
    const box = node && nodeBox(moved, d.id);
    if (!node || !box || (node.group && carried.has(node.group))) continue;
    const group = frameAt(moved, centre(box));
    if (group !== node.group) ops.push({ op: "update_node", id: d.id, group: group ?? null });
    if (group) grow.add(group);
  }
  return [...ops, ...growFrames(applied(doc, ops), grow)];
}

/** The document with these ops applied, or as it is if they don't apply (the caller's edit then reports why). */
export function applied(doc: DiagramDocument, ops: readonly DiagramOp[]): DiagramDocument {
  const r = applyOps(doc, ops);
  return r.ok ? r.document : doc;
}

/** Arrow keys: the selected nodes and frames moved by (dx, dy). */
export function nudgeOps(doc: DiagramDocument, ids: readonly string[], dx: number, dy: number): DiagramOp[] {
  const dropped = ids.flatMap((id) => {
    const at = doc.layout.nodes[id] ?? doc.layout.groups[id];
    return at ? [{ id, x: at.x + dx, y: at.y + dy }] : [];
  });
  return dropOps(doc, dropped);
}
