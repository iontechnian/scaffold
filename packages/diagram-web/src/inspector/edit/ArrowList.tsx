import type { DiagramDocument } from "@scaffold/diagram-core";
import type { DiagramSelection } from "../../selection.js";
import { nodeLabel, Ref } from "../parts.js";

/** A node's arrows, each naming the node at its other end; a click selects the arrow. */
export function ArrowList({ doc, nodeId, onSelect }: { doc: DiagramDocument; nodeId: string; onSelect: (sel: DiagramSelection) => void }) {
  const arrows = doc.edges.filter((e) => e.from === nodeId || e.to === nodeId);
  if (!arrows.length) return null;
  return (
    <section className="dg-arrows">
      <h4>Arrows</h4>
      <ul>
        {arrows.map((e) => {
          const other = e.from === nodeId ? e.to : e.from;
          return (
            <li key={e.id}>
              <Ref sel={{ kind: "edge", id: e.id }} label={`${e.from === nodeId ? "to" : "from"} ${nodeLabel(doc, other)}${e.label ? `: ${e.label}` : e.kind ? ` (${e.kind})` : ""}`} onSelect={onSelect} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
