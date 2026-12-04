import type { DiagramDocument, DiagramGroup } from "@scaffold/diagram-core";
import { nodeSize } from "@scaffold/diagram-core/layout/sizes";
import { MarkerType } from "@xyflow/react";
import type { DiagramSelection } from "../selection.js";
import { edgeSides, type Box } from "./edge-sides.js";
import type { ArrowEdge, CardNode, DiagramFlowNode, FrameNode } from "./flow-types.js";
import { toFlowPosition } from "./positions.js";

/**
 * A placed diagram as React Flow's nodes and edges: groups as frames (parents before children, as
 * React Flow requires), nodes as cards sized as layout sized them (`nodeSize`, D52 (2)), arrows
 * between the facing sides of their nodes. Frames take clicks only on their label. Something still without a position is left out.
 */
export function toFlow(doc: DiagramDocument, selection: DiagramSelection | null): { nodes: DiagramFlowNode[]; edges: ArrowEdge[] } {
  const { layout } = doc;
  const isSelected = (kind: DiagramSelection["kind"], id: string) => selection?.kind === kind && selection.id === id;
  const frameOf = (group: string | undefined) => (group && layout.groups[group] ? group : undefined);

  const frames: FrameNode[] = byDepth(doc.groups).flatMap((g) => {
    const at = layout.groups[g.id];
    if (!at) return [];
    const parent = frameOf(g.parent);
    return [
      {
        id: g.id,
        type: "frame",
        position: toFlowPosition(at, parent ? layout.groups[parent] : undefined),
        ...(parent ? { parentId: parent } : {}),
        width: at.w,
        height: at.h,
        // React Flow puts an inline `pointer-events: all` on a selectable node's wrapper, which a class
        // rule can't override; its `style` is spread after that. Only the frame's label takes clicks
        // (`.dg-frame-label`), so a click inside a frame reaches its members and the pane.
        style: { pointerEvents: "none" },
        selected: isSelected("group", g.id),
        data: { label: g.label, more: !!g.description },
      },
    ];
  });

  const boxes = new Map<string, Box>();
  const cards: CardNode[] = doc.nodes.flatMap((n) => {
    const at = layout.nodes[n.id];
    if (!at) return [];
    const { w, h } = nodeSize(n, layout);
    boxes.set(n.id, { x: at.x, y: at.y, w, h });
    const parent = frameOf(n.group);
    return [
      {
        id: n.id,
        type: "card",
        position: toFlowPosition(at, parent ? layout.groups[parent] : undefined),
        ...(parent ? { parentId: parent } : {}),
        width: w,
        height: h,
        selected: isSelected("node", n.id),
        data: { label: n.label, kind: n.kind ?? null, more: !!n.description || !!n.links?.length, color: at.color ?? null },
      },
    ];
  });

  const edges: ArrowEdge[] = doc.edges.flatMap((e) => {
    const from = boxes.get(e.from);
    const to = boxes.get(e.to);
    if (!from || !to) return [];
    // With waypoints (Q8, D58), the arrow leaves towards its first and arrives from its last.
    const points = layout.edges[e.id]?.points;
    const dot = (p: { x: number; y: number }): Box => ({ x: p.x, y: p.y, w: 0, h: 0 });
    const sides = points?.length ? { source: edgeSides(from, dot(points[0]!)).source, target: edgeSides(dot(points.at(-1)!), to).target } : edgeSides(from, to);
    const arrow = { type: MarkerType.ArrowClosed, width: 18, height: 18 };
    return [
      {
        id: e.id,
        type: "arrow",
        source: e.from,
        target: e.to,
        sourceHandle: sides.source,
        targetHandle: sides.target,
        markerEnd: arrow,
        ...(e.bidirectional ? { markerStart: arrow } : {}),
        selected: isSelected("edge", e.id),
        data: { label: e.label ?? null, kind: e.kind ?? null, points: points ?? null },
      },
    ];
  });

  return { nodes: [...frames, ...cards], edges };
}

/** Groups ordered so each comes after the group it sits in (validation keeps groups acyclic). */
function byDepth(groups: readonly DiagramGroup[]): DiagramGroup[] {
  const byId = new Map(groups.map((g) => [g.id, g]));
  const depth = (g: DiagramGroup): number => {
    let d = 0;
    for (let p = g.parent && byId.get(g.parent); p && d <= groups.length; p = p.parent && byId.get(p.parent)) d++;
    return d;
  };
  return groups.map((g) => ({ g, d: depth(g) })).sort((a, b) => a.d - b.d).map((x) => x.g);
}
