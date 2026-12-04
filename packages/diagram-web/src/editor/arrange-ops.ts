import type { DiagramDocument, DiagramOp } from "@scaffold/diagram-core";
import { diffOps } from "@scaffold/diagram-core/ops";

/**
 * Auto-arrange's ops, computed when the layout comes back: the arranged positions (and cleared bends)
 * for what is in `current`, the document as it is then, not as it was when the button was pressed.
 * Something removed meanwhile is left out; something added meanwhile keeps its own position. Pure.
 */
export function arrangeOps(current: DiagramDocument, arranged: DiagramDocument): DiagramOp[] {
  const take = <T,>(ids: readonly string[], mine: Record<string, T>, theirs: Record<string, T>) => {
    const out: Record<string, T> = { ...mine };
    for (const id of ids) if (theirs[id]) out[id] = theirs[id]!;
    return out;
  };
  const edges = { ...current.layout.edges };
  for (const e of current.edges) {
    const was = arranged.edges.find((x) => x.id === e.id);
    if (!was) continue;
    if (arranged.layout.edges[e.id]) edges[e.id] = arranged.layout.edges[e.id]!;
    else delete edges[e.id];
  }
  const target: DiagramDocument = {
    ...current,
    layout: {
      ...current.layout,
      nodes: take(current.nodes.map((n) => n.id), current.layout.nodes, arranged.layout.nodes),
      groups: take(current.groups.map((g) => g.id), current.layout.groups, arranged.layout.groups),
      edges,
    },
  };
  return diffOps(current, target);
}
