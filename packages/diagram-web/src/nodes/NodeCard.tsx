import type { NodeProps } from "@xyflow/react";
import type { CardNode } from "../flow/flow-types.js";
import { SideHandles } from "./SideHandles.js";

/** A diagram node: its label, a kind badge, and a dot when the inspector has a description or links to show. */
export function NodeCard({ data, selected }: NodeProps<CardNode>) {
  return (
    <div className={`dg-card${selected ? " selected" : ""}`} style={data.color ? { borderColor: data.color } : undefined}>
      <SideHandles />
      {data.kind && <span className="dg-kind">{data.kind}</span>}
      <span className="dg-label">{data.label}</span>
      {data.more && <span className="dg-more" title="Has a description or links: select it to read them" />}
    </div>
  );
}
