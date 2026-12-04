import { NodeResizer, type NodeProps } from "@xyflow/react";
import { EMPTY_GROUP } from "@scaffold/diagram-core/layout/sizes";
import { useCanvasEditing } from "../editor/edit-context.js";
import { InlineLabel } from "../editor/InlineLabel.js";
import type { FrameNode } from "../flow/flow-types.js";

/**
 * A group: a labelled frame around its members (a package, a deployment, a trust boundary). While
 * editing, a selected frame has resize handles and a double-click on its label edits it in place.
 */
export function GroupFrame({ id, data, selected }: NodeProps<FrameNode>) {
  const edit = useCanvasEditing();
  return (
    <div className={`dg-frame${selected ? " selected" : ""}`}>
      {edit && (
        <NodeResizer
          isVisible={!!selected}
          minWidth={EMPTY_GROUP.w / 2}
          minHeight={EMPTY_GROUP.h / 2}
          lineClassName="dg-resize-line"
          handleClassName="dg-resize-handle"
          onResizeEnd={(_, p) => edit.resized(id, { w: Math.round(p.width), h: Math.round(p.height) })}
        />
      )}
      {edit?.labelEditing === id ? (
        <InlineLabel className="frame" value={data.label} onDone={(label) => edit.finishLabelEdit(id, label)} />
      ) : (
        <span className="dg-frame-label">
          {data.label}
          {data.more && <span className="dg-more" title="Has a description: select it to read it" />}
        </span>
      )}
    </div>
  );
}
