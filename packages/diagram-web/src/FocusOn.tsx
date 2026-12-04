import { useReactFlow } from "@xyflow/react";
import { useEffect, useRef } from "react";
import type { DiagramSelection } from "./selection.js";

interface Props {
  /** What to centre on; null fits the whole diagram (or keeps the stored viewport) when the canvas opens. */
  target: DiagramSelection | null;
  /** Changes whenever the view should centre on `target` again. */
  seq: number;
  /**
   * Whether React Flow has started (its `onInit`): before that, the view can't be moved. Nodes come
   * with their sizes (`toFlow`), so nothing needs measuring before the view is set.
   */
  started: boolean;
  /** The stored viewport opens as it is (the canvas passes it as the default viewport). */
  keepViewport: boolean;
  edgeEnds: (id: string) => [string, string] | null;
}

/**
 * Sets the view once the canvas has started: fits the whole diagram, or centres on
 * `target` (a deep link's `#node=`), zoomed in to at least 100% so it is readable, and centres again
 * whenever `seq` changes. An arrow is centred between its ends. Done here rather than with React
 * Flow's `fitView` prop, whose own fit could land after the centring and undo it. Rendered inside ReactFlow.
 */
export function FocusOn({ target, seq, started, keepViewport, edgeEnds }: Props) {
  const flow = useReactFlow();
  const done = useRef<number | null>(null);

  useEffect(() => {
    if (!started || done.current === seq) return;
    const first = done.current === null;
    done.current = seq;
    const ids = target ? (target.kind === "edge" ? edgeEnds(target.id) : [target.id]) : null;
    const boxes = (ids ?? []).map((id) => flow.getInternalNode(id)).filter((n) => !!n);
    if (!boxes.length) {
      // Padding in pixels (a bare number is pixels since React Flow 13). An empty diagram isn't
      // fitted: React Flow would keep the fit queued and run it on the first node the editor adds.
      if (first && !keepViewport && flow.getNodes().length) void flow.fitView({ padding: 40, maxZoom: 1.25 });
      return;
    }
    const centre = (n: (typeof boxes)[number]) => ({
      x: n.internals.positionAbsolute.x + (n.measured.width ?? n.width ?? 0) / 2,
      y: n.internals.positionAbsolute.y + (n.measured.height ?? n.height ?? 0) / 2,
    });
    const points = boxes.map(centre);
    const x = points.reduce((s, p) => s + p.x, 0) / points.length;
    const y = points.reduce((s, p) => s + p.y, 0) / points.length;
    void flow.setCenter(x, y, { zoom: Math.max(flow.getZoom(), 1), duration: first ? 0 : 300 });
  }, [started, seq]);
  return null;
}
