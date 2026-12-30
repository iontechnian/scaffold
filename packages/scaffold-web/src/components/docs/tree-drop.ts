import type { DocNode } from "../../api";

/** Where a dragged page lands relative to the row it is dropped on. */
export type DropZone = "before" | "after" | "inside";

/** One `PATCH /api/docs/:id` a drop needs: the new parent (a doc id, or null for the top level) and position. */
export interface DocMove {
  id: string;
  parent: string | null;
  /** Omitted when nesting: the server puts the page last under its new parent. */
  position?: number;
}

/** Positions are sparse, in steps of this (as the server spaces them, decisions.md D35). */
const STEP = 1024;

interface Found {
  node: DocNode;
  parent: DocNode | null;
}

function find(nodes: readonly DocNode[], id: string, parent: DocNode | null = null): Found | null {
  for (const node of nodes) {
    if (node.id === id) return { node, parent };
    const inner = find(node.children, id, node);
    if (inner) return inner;
  }
  return null;
}

/**
 * The moves that put `dragged` before, after or inside `target` in a collection's tree: usually one,
 * with a position between its new neighbours; when they leave no room between them, every sibling is
 * renumbered in steps of 1024. Null when the drop isn't allowed (onto itself or its own subtree, or
 * under an archived doc, which the server refuses as a parent), and an empty list when it changes nothing.
 */
export function planDrop(tree: readonly DocNode[], dragged: string, target: string, zone: DropZone): DocMove[] | null {
  const from = find(tree, dragged);
  const to = find(tree, target);
  if (!from || !to || dragged === target || find(from.node.children, target)) return null;
  // The server refuses an archived parent (the docs under one are fine, as only the direct parent is checked).
  if (zone === "inside" ? to.node.archived : to.parent?.archived) return null;
  const currentParent = from.parent?.id ?? null;
  if (zone === "inside") return currentParent === target && to.node.children.at(-1)?.id === dragged ? [] : [{ id: dragged, parent: target }];

  const parent = to.parent?.id ?? null;
  const siblings = (to.parent ? to.parent.children : tree).filter((n) => n.id !== dragged);
  const at = siblings.findIndex((n) => n.id === target) + (zone === "after" ? 1 : 0);
  const before = siblings[at - 1];
  const after = siblings[at];
  if (currentParent === parent && (to.parent ? to.parent.children : tree).indexOf(from.node) === at) return [];

  const lo = before?.position;
  const hi = after?.position;
  if (lo === undefined || hi === undefined || hi - lo > 1) {
    const position = lo === undefined ? (hi === undefined ? STEP : hi - STEP) : hi === undefined ? lo + STEP : Math.floor((lo + hi) / 2);
    return [{ id: dragged, parent, position }];
  }
  const order = [...siblings.slice(0, at).map((n) => n.id), dragged, ...siblings.slice(at).map((n) => n.id)];
  return order.map((id, i) => ({ id, parent, position: (i + 1) * STEP }));
}
