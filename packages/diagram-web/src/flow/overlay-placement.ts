import type { DiagramDocument } from "@scaffold/diagram-core";

type Entries<T> = Record<string, T>;

/**
 * `doc` with the positions `placeNew` gave `from` (as `placed`) carried over, while a newer `doc` is
 * still being placed: an entry `doc` lacks, or still has exactly as `from` had it, takes `placed`'s;
 * one changed since (a node just dragged) and anything new keep `doc`'s. So the editor draws, and
 * builds its next ops from, the current document rather than the last one placed. Pure.
 */
export function overlayPlacement(doc: DiagramDocument, from: DiagramDocument, placed: DiagramDocument): DiagramDocument {
  if (doc === from) return placed;
  const pick = <T,>(ids: readonly string[], now: Entries<T>, was: Entries<T>, then: Entries<T>): Entries<T> => {
    const out: Entries<T> = { ...now };
    for (const id of ids) {
      const mine = now[id];
      if (then[id] && (!mine || (was[id] && JSON.stringify(mine) === JSON.stringify(was[id])))) out[id] = then[id]!;
    }
    return out;
  };
  return {
    ...doc,
    layout: {
      ...doc.layout,
      nodes: pick(doc.nodes.map((n) => n.id), doc.layout.nodes, from.layout.nodes, placed.layout.nodes),
      groups: pick(doc.groups.map((g) => g.id), doc.layout.groups, from.layout.groups, placed.layout.groups),
    },
  };
}
