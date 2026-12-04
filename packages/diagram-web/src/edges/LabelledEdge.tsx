import { BaseEdge, getSmoothStepPath, type EdgeProps } from "@xyflow/react";
import type { ArrowEdge } from "../flow/flow-types.js";

/**
 * An arrow: React Flow's smooth-step route (Q8's leaning: built-in edges, not stored routes), with
 * its label on it, or its kind in muted text when it has no label.
 */
export function LabelledEdge(props: EdgeProps<ArrowEdge>) {
  const { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, markerEnd, markerStart, data, selected } = props;
  const [path, labelX, labelY] = getSmoothStepPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, borderRadius: 8 });
  const text = data?.label ?? data?.kind ?? undefined;
  return (
    <BaseEdge
      id={props.id}
      path={path}
      markerEnd={markerEnd}
      markerStart={markerStart}
      className={selected ? "dg-arrow selected" : "dg-arrow"}
      label={text}
      labelX={labelX}
      labelY={labelY}
      labelShowBg
      labelBgPadding={[6, 3]}
      labelBgBorderRadius={4}
      labelStyle={data?.label ? undefined : { fontStyle: "italic", opacity: 0.75 }}
      interactionWidth={16}
    />
  );
}
