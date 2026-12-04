/** What is selected on the canvas: one node, edge or group, by id. */
export interface DiagramSelection {
  kind: "node" | "edge" | "group";
  id: string;
}

export const sameSelection = (a: DiagramSelection | null | undefined, b: DiagramSelection | null | undefined) =>
  (a ?? null) === (b ?? null) || (!!a && !!b && a.kind === b.kind && a.id === b.id);
