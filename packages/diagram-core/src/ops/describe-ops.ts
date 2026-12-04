import type { DiagramDocument } from "../model/diagram.types.js";
import type { DiagramOp } from "./op.types.js";

/** At most this many names in one part of a summary; the rest are counted. */
const MAX_NAMES = 5;

interface Part {
  one: string;
  many: string;
  items: string[];
}

/**
 * What a list of applied ops changed, in words, by label rather than id (docs/suite/diagram.md §3):
 * "added nodes Auth service, Token store; connected API to Auth service". Phrases are grouped by
 * what was done, in the order they first happen, each listing up to five names. Fields an update
 * set to what they already were are left out, and so are updates to things the same ops added
 * (the "added" phrase covers them). Nodes are named by their label, edges by "From -> To", and
 * removed things by their label before the ops. An empty string when nothing changed.
 *
 * Pure, like `applyOps`: `before` and `after` are the documents either side of the ops.
 */
export function describeOps(before: DiagramDocument, after: DiagramDocument, ops: readonly DiagramOp[]): string {
  const parts = new Map<string, Part>();
  const add = (key: string, one: string, many: string, item: string) => {
    const part = parts.get(key) ?? { one, many, items: [] };
    if (!part.items.includes(item)) part.items.push(item);
    parts.set(key, part);
  };
  const was = index(before);
  const now = index(after);
  const nodeName = (id: string) => now.nodes.get(id)?.label ?? was.nodes.get(id)?.label ?? id;
  const oldNodeName = (id: string) => was.nodes.get(id)?.label ?? id;
  const groupName = (id: string) => now.groups.get(id)?.label ?? was.groups.get(id)?.label ?? id;
  const moved = new Set<string>();
  // Edges removed by their own op are described there, not again as a removed node's.
  // A node's edges are counted with the first removed node they touch, so an edge between two
  // removed nodes counts once.
  const removedEdges = new Set(ops.filter((op) => op.op === "remove_edge").map((op) => op.id));

  for (const op of ops) {
    switch (op.op) {
      case "add_node":
        if (now.nodes.has(op.id)) add("add_node", "added node", "added nodes", nodeName(op.id));
        break;
      case "add_group":
        if (now.groups.has(op.id)) add("add_group", "added group", "added groups", groupName(op.id));
        break;
      case "add_edge": {
        const edge = now.edges.get(op.id);
        if (edge) add("connect", "connected", "connected", `${nodeName(edge.from)} to ${nodeName(edge.to)}`);
        break;
      }
      case "update_node":
      case "update_group": {
        const what = op.op === "update_node" ? "node" : "group";
        const old = (what === "node" ? was.nodes : was.groups).get(op.id) as Record<string, unknown> | undefined;
        const cur = (what === "node" ? now.nodes : now.groups).get(op.id) as Record<string, unknown> | undefined;
        if (!old || !cur) break; // added or removed by these ops: described there
        const name = String(cur.label);
        const place = what === "node" ? "group" : "parent";
        const changed = changedFields(old, cur, op);
        if (changed.includes("label")) add("rename", "renamed", "renamed", `${String(old.label)} to ${name}`);
        if (changed.includes(place)) {
          const into = cur[place] as string | undefined;
          add("regroup", "moved", "moved", into ? `${name} into ${groupName(into)}` : `${name} out of ${groupName(old[place] as string)}`);
        }
        const rest = changed.filter((k) => k !== "label" && k !== place);
        if (rest.length) add(`update_${what}`, `updated ${what}`, `updated ${what}s`, `${name} (${rest.join(", ")})`);
        break;
      }
      case "update_edge": {
        const old = was.edges.get(op.id);
        const cur = now.edges.get(op.id);
        if (!old || !cur) break;
        const changed = changedFields(old as unknown as Record<string, unknown>, cur as unknown as Record<string, unknown>, op);
        if (changed.length) add("update_edge", "updated edge", "updated edges", `${nodeName(cur.from)} -> ${nodeName(cur.to)} (${changed.join(", ")})`);
        break;
      }
      case "remove_edge": {
        const edge = was.edges.get(op.id);
        if (edge && !now.edges.has(op.id)) add("disconnect", "disconnected", "disconnected", `${oldNodeName(edge.from)} from ${oldNodeName(edge.to)}`);
        break;
      }
      case "remove_node": {
        const node = was.nodes.get(op.id);
        if (!node || now.nodes.has(op.id)) break;
        const gone = before.edges.filter((e) => (e.from === op.id || e.to === op.id) && !now.edges.has(e.id) && !removedEdges.has(e.id));
        for (const e of gone) removedEdges.add(e.id);
        const edges = gone.length;
        add("remove_node", "removed node", "removed nodes", edges ? `${node.label} (and ${edges} ${edges === 1 ? "edge" : "edges"})` : node.label);
        break;
      }
      case "remove_group": {
        const group = was.groups.get(op.id);
        if (group && !now.groups.has(op.id)) add("remove_group", "removed group", "removed groups", group.label);
        break;
      }
      case "move":
        // Something the same ops remove is described by its removal, not as moved.
        if (layoutOf(after, op.id) !== null && JSON.stringify(layoutOf(before, op.id)) !== JSON.stringify(layoutOf(after, op.id))) moved.add(op.id);
        break;
    }
  }

  const phrases = [...parts.values()].map((p) => `${p.items.length === 1 ? p.one : p.many} ${names(p.items)}`);
  const rearranged = counted(moved, after);
  if (rearranged) phrases.push(`rearranged the layout (${rearranged})`);
  return phrases.join("; ");
}

/** The fields an update op gave whose value it changed. */
function changedFields(old: Record<string, unknown>, cur: Record<string, unknown>, op: object): string[] {
  return Object.keys(op).filter((k) => k !== "op" && k !== "id" && JSON.stringify(old[k]) !== JSON.stringify(cur[k]));
}

function index(doc: DiagramDocument) {
  return {
    nodes: new Map(doc.nodes.map((n) => [n.id, n])),
    edges: new Map(doc.edges.map((e) => [e.id, e])),
    groups: new Map(doc.groups.map((g) => [g.id, g])),
  };
}

function layoutOf(doc: DiagramDocument, id: string): unknown {
  return doc.layout.nodes[id] ?? doc.layout.groups[id] ?? doc.layout.edges[id] ?? null;
}

/** "2 nodes, 1 edge": what the moved ids are. */
function counted(ids: Set<string>, doc: DiagramDocument): string {
  const count = (n: number, one: string) => (n ? [`${n} ${one}${n === 1 ? "" : "s"}`] : []);
  const has = (list: { id: string }[]) => list.filter((t) => ids.has(t.id)).length;
  return [...count(has(doc.nodes), "node"), ...count(has(doc.groups), "group"), ...count(has(doc.edges), "edge")].join(", ");
}

/** "A, B, C" (as diagram.md §3 writes it); past five, "A, B, C, D, E and 3 more". */
function names(items: string[]): string {
  if (items.length > MAX_NAMES) return `${items.slice(0, MAX_NAMES).join(", ")} and ${items.length - MAX_NAMES} more`;
  return items.join(", ");
}
