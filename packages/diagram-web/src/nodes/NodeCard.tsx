import type { NodeProps } from "@xyflow/react";
import { useCanvasEditing } from "../editor/edit-context.js";
import { InlineLabel } from "../editor/InlineLabel.js";
import type { CardNode } from "../flow/flow-types.js";
import { SideHandles } from "./SideHandles.js";

/**
 * A diagram node: its label, a kind badge, and a dot when the inspector has a description or links
 * to show. While editing, its handles connect arrows and a double-click edits the label in place.
 */
export function NodeCard({ id, data, selected }: NodeProps<CardNode>) {
  const edit = useCanvasEditing();
  return (
    <div className={`dg-card${selected ? " selected" : ""}`} style={data.color ? { borderColor: data.color } : undefined}>
      <SideHandles connectable={!!edit} />
      {data.kind && <span className="dg-kind">{data.kind}</span>}
      {edit?.labelEditing === id ? (
        <InlineLabel value={data.label} onDone={(label) => edit.finishLabelEdit(id, label)} />
      ) : (
        <span className="dg-label">{data.label}</span>
      )}
      {data.more && <span className="dg-more" title="Has a description or links: select it to read them" />}
    </div>
  );
}
