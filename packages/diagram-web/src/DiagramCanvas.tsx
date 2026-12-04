import type { DiagramDocument } from "@scaffold/diagram-core";
import { Background, ConnectionMode, Controls, MiniMap, ReactFlow, type EdgeTypes, type NodeTypes } from "@xyflow/react";
import { useMemo, useState } from "react";
import { LabelledEdge } from "./edges/LabelledEdge.js";
import { FocusOn } from "./FocusOn.js";
import type { DiagramFlowNode } from "./flow/flow-types.js";
import { toFlow } from "./flow/to-flow.js";
import { GroupFrame } from "./nodes/GroupFrame.js";
import { NodeCard } from "./nodes/NodeCard.js";
import type { DiagramSelection } from "./selection.js";

const nodeTypes: NodeTypes = { card: NodeCard, frame: GroupFrame } as NodeTypes;
const edgeTypes: EdgeTypes = { arrow: LabelledEdge } as EdgeTypes;

export interface DiagramCanvasProps {
  /** A placed diagram (every node and group has a position; see `usePlacedDiagram`). */
  doc: DiagramDocument;
  selection: DiagramSelection | null;
  onSelectionChange: (sel: DiagramSelection | null) => void;
  /** What to centre the view on, e.g. a deep link's node; the view fits the whole diagram otherwise. */
  focus?: DiagramSelection | null;
  /** Changes whenever the view should centre on `focus` again. */
  focusSeq?: number;
  /** A fixed size, for rendering without a browser to measure the container (tests). */
  width?: number;
  height?: number;
}

/**
 * The read-only canvas (diagram.md §6, Viewing): nodes as cards, groups as frames, labelled arrows;
 * pan, zoom, fit to view and a minimap. Clicking selects; nothing moves or connects. It keeps its
 * own React Flow store, so it needs no ReactFlowProvider (and renders on the server, for tests).
 */
export function DiagramCanvas({ doc, selection, onSelectionChange, focus, focusSeq = 0, width, height }: DiagramCanvasProps) {
  const [started, setStarted] = useState(false);
  const { nodes, edges } = useMemo(() => toFlow(doc, selection), [doc, selection]);
  const edgeEnds = (id: string) => {
    const e = doc.edges.find((x) => x.id === id);
    return e ? ([e.from, e.to] as [string, string]) : null;
  };
  const select = (n: DiagramFlowNode) => onSelectionChange({ kind: n.type === "frame" ? "group" : "node", id: n.id });
  return (
    <ReactFlow
      className="dg-canvas"
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      connectionMode={ConnectionMode.Loose}
      nodesDraggable={false}
      nodesConnectable={false}
      edgesReconnectable={false}
      elementsSelectable
      deleteKeyCode={null}
      onNodeClick={(_, n) => select(n as DiagramFlowNode)}
      onEdgeClick={(_, e) => onSelectionChange({ kind: "edge", id: e.id })}
      onPaneClick={() => onSelectionChange(null)}
      onInit={() => setStarted(true)}
      {...(doc.layout.viewport ? { defaultViewport: doc.layout.viewport } : {})}
      minZoom={0.1}
      maxZoom={2.5}
      {...(width !== undefined ? { width } : {})}
      {...(height !== undefined ? { height } : {})}
    >
      <Background gap={20} />
      <Controls showInteractive={false} />
      <MiniMap pannable zoomable nodeClassName={(n) => (n.type === "frame" ? "dg-mini-frame" : "dg-mini-card")} />
      <FocusOn target={focus ?? null} seq={focusSeq} started={started} keepViewport={!!doc.layout.viewport} edgeEnds={edgeEnds} />
    </ReactFlow>
  );
}
