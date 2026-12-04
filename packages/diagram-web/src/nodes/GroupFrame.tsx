import type { NodeProps } from "@xyflow/react";
import type { FrameNode } from "../flow/flow-types.js";

/** A group: a labelled frame around its members (a package, a deployment, a trust boundary). */
export function GroupFrame({ data, selected }: NodeProps<FrameNode>) {
  return (
    <div className={`dg-frame${selected ? " selected" : ""}`}>
      <span className="dg-frame-label">
        {data.label}
        {data.more && <span className="dg-more" title="Has a description: select it to read it" />}
      </span>
    </div>
  );
}
