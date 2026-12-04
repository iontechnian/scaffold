import type { DiagramPoint } from "@scaffold/diagram-core";
import { useReactFlow } from "@xyflow/react";
import { useState, type PointerEvent } from "react";

/**
 * The draggable waypoints of a selected arrow while editing (Q8, D58): drag one to reroute the
 * arrow, double-click it to remove it. `onChange` gets the points once a drag ends; `onDrag` the
 * points while dragging, so the arrow follows the pointer.
 */
export function Waypoints({ points, onDrag, onChange }: { points: readonly DiagramPoint[]; onDrag: (p: DiagramPoint[] | null) => void; onChange: (p: DiagramPoint[] | null) => void }) {
  const flow = useReactFlow();
  // The bend being dragged, and whether the pointer has moved since it went down: a click alone moves nothing.
  const [dragging, setDragging] = useState<{ i: number; moved: boolean } | null>(null);
  const at = (e: PointerEvent, i: number) => {
    const p = flow.screenToFlowPosition({ x: e.clientX, y: e.clientY });
    return points.map((q, j) => (j === i ? { x: Math.round(p.x), y: Math.round(p.y) } : q));
  };
  return (
    <g className="dg-waypoints">
      {points.map((p, i) => (
        <circle
          key={i}
          className="dg-waypoint nodrag nopan"
          cx={p.x}
          cy={p.y}
          r={6}
          onPointerDown={(e) => {
            e.stopPropagation();
            e.currentTarget.setPointerCapture(e.pointerId);
            setDragging({ i, moved: false });
          }}
          onPointerMove={(e) => {
            if (dragging?.i !== i) return;
            if (!dragging.moved) setDragging({ i, moved: true });
            onDrag(at(e, i));
          }}
          onPointerUp={(e) => {
            if (dragging?.i !== i) return;
            setDragging(null);
            onDrag(null);
            if (dragging.moved) onChange(at(e, i));
          }}
          // React events bubble up to React Flow's pane, whose click would clear the selection.
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => {
            e.stopPropagation();
            const rest = points.filter((_, j) => j !== i);
            onChange(rest.length ? rest : null);
          }}
        >
          <title>Drag to move this bend; double-click to remove it</title>
        </circle>
      ))}
    </g>
  );
}
