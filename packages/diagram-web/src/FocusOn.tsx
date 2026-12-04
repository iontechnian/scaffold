import { useNodesInitialized, useReactFlow } from "@xyflow/react";
import { useEffect, useRef } from "react";
import type { DiagramSelection } from "./selection.js";

/**
 * Centres the view on `target` (a deep link's `#node=`) once the canvas has measured its nodes, and
 * again whenever `seq` changes; zooms in to at least 100% so the node is readable. An arrow is
 * centred between its ends. Rendered inside ReactFlow.
 */
export function FocusOn({ target, seq, edgeEnds }: { target: DiagramSelection | null; seq: number; edgeEnds: (id: string) => [string, string] | null }) {
  const flow = useReactFlow();
  const ready = useNodesInitialized();
  const done = useRef<number | null>(null);

  useEffect(() => {
    if (!ready || !target || done.current === seq) return;
    const ids = target.kind === "edge" ? edgeEnds(target.id) : [target.id];
    const boxes = (ids ?? []).map((id) => flow.getInternalNode(id)).filter((n) => !!n);
    if (!boxes.length) return;
    done.current = seq;
    const centre = (n: (typeof boxes)[number]) => ({
      x: n.internals.positionAbsolute.x + (n.measured.width ?? n.width ?? 0) / 2,
      y: n.internals.positionAbsolute.y + (n.measured.height ?? n.height ?? 0) / 2,
    });
    const points = boxes.map(centre);
    const x = points.reduce((s, p) => s + p.x, 0) / points.length;
    const y = points.reduce((s, p) => s + p.y, 0) / points.length;
    // After the initial fit-to-view, which runs when the nodes are measured too.
    const frame = requestAnimationFrame(() => void flow.setCenter(x, y, { zoom: Math.max(flow.getZoom(), 1), duration: 300 }));
    return () => cancelAnimationFrame(frame);
  }, [ready, seq]);
  return null;
}
