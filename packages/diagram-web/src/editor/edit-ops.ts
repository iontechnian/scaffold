import type { DiagramDocument, DiagramOp } from "@scaffold/diagram-core";
import { GROUP_PADDING, nodeSize } from "@scaffold/diagram-core/layout/sizes";
import { growFrames } from "./frame-fit.js";
import { frameAt, nodeBox, snap, union } from "./geometry.js";
import { applied } from "./move-ops.js";
import { newId } from "./new-id.js";

/** A new node named `label`, centred on a point of the canvas, in the frame it lands in. */
export function addNodeOps(doc: DiagramDocument, at: { x: number; y: number }, label: string): { id: string; ops: DiagramOp[] } {
  const id = newId(doc, label);
  const { w, h } = nodeSize({ id, label }, { nodes: {}, groups: {}, edges: {} });
  const group = frameAt(doc, at);
  const ops: DiagramOp[] = [
    { op: "add_node", id, label, ...(group ? { group } : {}) },
    { op: "move", id, x: snap(at.x - w / 2), y: snap(at.y - h / 2) },
  ];
  return { id, ops: group ? [...ops, ...growFrames(applied(doc, ops), [group])] : ops };
}

/** An arrow from one node to another, as drawn from a handle; none from a node to itself. */
export function connectOps(doc: DiagramDocument, from: string, to: string): { id: string; ops: DiagramOp[] } | null {
  if (from === to || !doc.nodes.some((n) => n.id === from) || !doc.nodes.some((n) => n.id === to)) return null;
  const id = newId(doc, `${from}-${to}`, "edge");
  return { id, ops: [{ op: "add_edge", id, from, to }] };
}

/**
 * Delete: the selected arrows, nodes (with their arrows) and groups (whose members move up to the
 * parent group, D53). An arrow whose node is also removed goes with the node.
 */
export function deleteOps(doc: DiagramDocument, ids: readonly string[]): DiagramOp[] {
  const chosen = new Set(ids);
  const nodes = doc.nodes.filter((n) => chosen.has(n.id)).map((n) => n.id);
  const gone = new Set(nodes);
  const edges = doc.edges.filter((e) => chosen.has(e.id) && !gone.has(e.from) && !gone.has(e.to));
  return [
    ...edges.map((e) => ({ op: "remove_edge" as const, id: e.id })),
    ...nodes.map((id) => ({ op: "remove_node" as const, id })),
    ...doc.groups.filter((g) => chosen.has(g.id)).map((g) => ({ op: "remove_group" as const, id: g.id })),
  ];
}

/** Ctrl+D: copies of the selected nodes, 40 units down and right, with the arrows between them. */
export function duplicateOps(doc: DiagramDocument, ids: readonly string[]): { ids: string[]; ops: DiagramOp[] } {
  const work = structuredClone(doc);
  const ops: DiagramOp[] = [];
  const copies = new Map<string, string>();
  for (const node of doc.nodes.filter((n) => ids.includes(n.id))) {
    const id = newId(work, node.label);
    copies.set(node.id, id);
    work.nodes.push({ ...node, id });
    const { id: _id, ...fields } = node;
    ops.push({ op: "add_node", id, ...fields });
    const at = doc.layout.nodes[node.id];
    if (at) ops.push({ op: "move", id, ...at, x: at.x + 40, y: at.y + 40 });
  }
  for (const e of doc.edges.filter((x) => copies.has(x.from) && copies.has(x.to))) {
    const id = newId(work, `${copies.get(e.from)}-${copies.get(e.to)}`, "edge");
    work.edges.push({ ...e, id });
    const { id: _id, ...fields } = e;
    ops.push({ op: "add_edge", id, ...fields, from: copies.get(e.from)!, to: copies.get(e.to)! });
  }
  const groups = new Set(doc.nodes.filter((n) => copies.has(n.id) && n.group).map((n) => n.group!));
  return { ids: [...copies.values()], ops: groups.size ? [...ops, ...growFrames(applied(doc, ops), groups)] : ops };
}

/**
 * "Group": a new group around the selected nodes and groups, its frame fitted around them; it sits
 * in the group they share, if they all share one.
 */
export function groupOps(doc: DiagramDocument, ids: readonly string[], label = "Group"): { id: string; ops: DiagramOp[] } | null {
  // Something whose group (or a group above it) is selected too goes into the new group with it.
  const chosen = new Set(ids);
  const parentOf = (id: string | undefined) => doc.groups.find((g) => g.id === id)?.parent;
  const within = (group: string | undefined) => {
    for (let g = group, seen = 0; g && seen <= doc.groups.length; g = parentOf(g), seen++) if (chosen.has(g)) return true;
    return false;
  };
  const nodes = doc.nodes.filter((n) => chosen.has(n.id) && !within(n.group));
  const groups = doc.groups.filter((g) => chosen.has(g.id) && !within(g.parent));
  if (!nodes.length && !groups.length) return null;
  const outer = new Set([...nodes.map((n) => n.group), ...groups.map((g) => g.parent)]);
  const parent = outer.size === 1 ? [...outer][0] : undefined;
  const id = newId(doc, label, "group");
  const ops: DiagramOp[] = [
    { op: "add_group", id, label, ...(parent ? { parent } : {}) },
    ...nodes.map((n) => ({ op: "update_node" as const, id: n.id, group: id })),
    ...groups.map((g) => ({ op: "update_group" as const, id: g.id, parent: id })),
  ];
  const box = union([...nodes.flatMap((n) => nodeBox(doc, n.id) ?? []), ...groups.flatMap((g) => doc.layout.groups[g.id] ?? [])]);
  if (box) {
    const x = box.x - GROUP_PADDING.left;
    const y = box.y - GROUP_PADDING.top;
    ops.push({ op: "move", id, x, y, w: box.w + GROUP_PADDING.left + GROUP_PADDING.right, h: box.h + GROUP_PADDING.top + GROUP_PADDING.bottom });
  }
  return { id, ops: parent ? [...ops, ...growFrames(applied(doc, ops), [parent])] : ops };
}
