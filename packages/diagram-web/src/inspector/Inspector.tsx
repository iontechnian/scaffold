import type { DiagramSelection } from "../selection.js";
import { EdgeInspector } from "./EdgeInspector.js";
import { GroupInspector } from "./GroupInspector.js";
import { NodeInspector } from "./NodeInspector.js";
import type { InspectorProps } from "./parts.js";

/** The panel for what is selected: a node, an arrow or a group. */
export function Inspector({ selection, ...p }: InspectorProps & { selection: DiagramSelection }) {
  const Body = selection.kind === "node" ? NodeInspector : selection.kind === "edge" ? EdgeInspector : GroupInspector;
  return (
    <aside className="dg-inspector" aria-label="Inspector">
      <Body id={selection.id} {...p} />
    </aside>
  );
}
