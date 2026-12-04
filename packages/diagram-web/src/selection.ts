import type { DiagramDocument } from "@scaffold/diagram-core";

/** What is selected on the canvas: one node, edge or group, by id. */
export interface DiagramSelection {
  kind: "node" | "edge" | "group";
  id: string;
}

export const sameSelection = (a: DiagramSelection | null | undefined, b: DiagramSelection | null | undefined) =>
  (a ?? null) === (b ?? null) || (!!a && !!b && a.kind === b.kind && a.id === b.id);

/** Whether the diagram has the selected node, edge or group. */
export function selectionExists(doc: DiagramDocument, sel: DiagramSelection): boolean {
  const list = sel.kind === "node" ? doc.nodes : sel.kind === "edge" ? doc.edges : doc.groups;
  return list.some((x) => x.id === sel.id);
}

/** What an id names in the diagram (ids are unique across nodes, edges and groups), as a selection. */
export function selectionOf(doc: DiagramDocument, id: string): DiagramSelection | null {
  if (doc.nodes.some((n) => n.id === id)) return { kind: "node", id };
  if (doc.edges.some((e) => e.id === id)) return { kind: "edge", id };
  if (doc.groups.some((g) => g.id === id)) return { kind: "group", id };
  return null;
}
