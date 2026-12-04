import { BaseEdge, EdgeLabelRenderer, getSmoothStepPath, type EdgeProps } from "@xyflow/react";
import type { DiagramPoint } from "@scaffold/diagram-core";
import { useState } from "react";
import { useCanvasEditing } from "../editor/edit-context.js";
import { InlineLabel } from "../editor/InlineLabel.js";
import type { ArrowEdge } from "../flow/flow-types.js";
import { waypointPath } from "./waypoint-path.js";
import { Waypoints } from "./Waypoints.js";

/**
 * An arrow (Q8, decisions.md D58): React Flow's smooth-step route, or straight segments through the
 * waypoints the person added; its label on it, or its kind in muted text when it has no label.
 * While editing, a double-click edits the label in place and a selected arrow's waypoints drag.
 */
export function LabelledEdge(props: EdgeProps<ArrowEdge>) {
  const { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, markerEnd, markerStart, data, selected } = props;
  const edit = useCanvasEditing();
  const [moving, setMoving] = useState<DiagramPoint[] | null>(null);
  const points = moving ?? data?.points ?? null;
  const [path, labelX, labelY] = points?.length
    ? ((r) => [r.path, r.label.x, r.label.y] as const)(waypointPath({ x: sourceX, y: sourceY }, points, { x: targetX, y: targetY }))
    : getSmoothStepPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, borderRadius: 8 });
  const text = data?.label ?? data?.kind ?? undefined;
  const labelling = edit?.labelEditing === props.id;
  return (
    <>
      <BaseEdge
        id={props.id}
        path={path}
        markerEnd={markerEnd}
        markerStart={markerStart}
        className={selected ? "dg-arrow selected" : "dg-arrow"}
        label={labelling ? undefined : text}
        labelX={labelX}
        labelY={labelY}
        labelShowBg
        labelBgPadding={[6, 3]}
        labelBgBorderRadius={4}
        labelStyle={data?.label ? undefined : { fontStyle: "italic", opacity: 0.75 }}
        interactionWidth={16}
      />
      {labelling && (
        <EdgeLabelRenderer>
          <div className="dg-edge-label-edit nodrag nopan" style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}>
            <InlineLabel value={data?.label ?? ""} placeholder="Label" onDone={(label) => edit.finishLabelEdit(props.id, label)} />
          </div>
        </EdgeLabelRenderer>
      )}
      {edit && selected && !!points?.length && <Waypoints points={points} onDrag={setMoving} onChange={(p) => edit.setPoints(props.id, p)} />}
    </>
  );
}
