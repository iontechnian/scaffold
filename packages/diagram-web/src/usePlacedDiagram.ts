import type { DiagramDocument } from "@scaffold/diagram-core";
import { useEffect, useMemo, useState } from "react";
import { needsPlacement } from "./flow/needs-placement.js";
import { overlayPlacement } from "./flow/overlay-placement.js";

/**
 * The diagram with every node and group given a position. Nodes an agent added have none until the
 * server places them (diagram.md §4); anything still unplaced goes through diagram-core's `placeNew`
 * here, which leaves the stored positions alone. Layout (and ELK with it) is loaded only when a
 * diagram needs it, as its own chunk. Null until a first placement; while a newer document is being
 * placed, it is shown with the last placement's positions carried over (`overlayPlacement`), so a
 * reload doesn't blank the canvas and an edit shows at once. An error is cleared when a newer
 * document starts being placed.
 */
export function usePlacedDiagram(doc: DiagramDocument): { placed: DiagramDocument | null; error: string | null } {
  const missing = needsPlacement(doc);
  const [last, setLast] = useState<{ from: DiagramDocument; placed: DiagramDocument } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!missing) return;
    let live = true;
    // A failure belongs to the version it happened on: a newer one is laid out (and shown as such) afresh.
    setError(null);
    import("@scaffold/diagram-core/layout")
      .then((layout) => layout.placeNew(doc))
      .then(
        (d) => {
          if (!live) return;
          setLast({ from: doc, placed: d });
          setError(null);
        },
        (e: unknown) => live && setError(`Couldn't lay out the new nodes: ${e instanceof Error ? e.message : String(e)}`),
      );
    return () => {
      live = false;
    };
  }, [doc, missing]);
  const placed = useMemo(() => (missing && last ? overlayPlacement(doc, last.from, last.placed) : null), [doc, missing, last]);
  return { placed: missing ? placed : doc, error: missing ? error : null };
}
