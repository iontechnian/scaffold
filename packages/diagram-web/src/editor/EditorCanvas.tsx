import type { DiagramDocument, DiagramOp } from "@scaffold/diagram-core";
import {
  Background,
  ConnectionMode,
  Controls,
  MiniMap,
  ReactFlow,
  type EdgeChangeset,
  type EdgeTypes,
  type NodeChangeset,
  type NodeTypes,
  type ReactFlowInstance,
} from "@xyflow/react";
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { LabelledEdge } from "../edges/LabelledEdge.js";
import { FocusOn } from "../FocusOn.js";
import type { ArrowEdge, DiagramFlowNode } from "../flow/flow-types.js";
import { toFlow } from "../flow/to-flow.js";
import { GroupFrame } from "../nodes/GroupFrame.js";
import { NodeCard } from "../nodes/NodeCard.js";
import type { DiagramSelection } from "../selection.js";
import { connectOps } from "./edit-ops.js";
import { dropOps } from "./move-ops.js";

const nodeTypes: NodeTypes = { card: NodeCard, frame: GroupFrame } as NodeTypes;
const edgeTypes: EdgeTypes = { arrow: LabelledEdge } as EdgeTypes;
export type Flow = ReactFlowInstance<DiagramFlowNode, ArrowEdge>;

export interface EditorCanvasProps {
  /** The local document, every node and group placed. */
  doc: DiagramDocument;
  /** The ids selected (nodes, arrows and groups); several with Shift or Ctrl. */
  selected: readonly string[];
  onSelected: (ids: string[]) => void;
  /** An edit: its ops, and what to select after it. */
  onOps: (ops: DiagramOp[], select?: string[]) => void;
  /** A double-click on the empty canvas, in diagram coordinates and in pixels within the canvas. */
  onAddAt: (at: { x: number; y: number }, screen: { x: number; y: number }) => void;
  onDoubleClickItem: (id: string) => void;
  /** React Flow's handle, for the editor's own use (adding a node in the middle of the view). */
  onFlow: (flow: Flow) => void;
  focus: DiagramSelection | null;
  focusSeq: number;
}

/**
 * The canvas while editing (diagram.md §6, Editing): nodes drag, frames drag with what is in them and
 * resize, arrows are drawn from a node's handles to another node (its handle or anywhere on it),
 * Shift or Ctrl adds to the selection, and Shift-drag selects a box. React Flow keeps the nodes as
 * they are dragged; the document changes only through ops, when a drag ends. Keys are the editor's (`useEditorKeys`).
 */
export function EditorCanvas({ doc, selected, onSelected, onOps, onAddAt, onDoubleClickItem, onFlow, focus, focusSeq }: EditorCanvasProps) {
  const flow = useRef<Flow | null>(null);
  const [started, setStarted] = useState(false);
  const base = useMemo(() => toFlow(doc, null), [doc]);
  const key = selected.join("\n");
  // The selection as the person last changed it, kept between React Flow's node and edge callbacks
  // (one click can unselect an arrow and select a node, in two calls).
  const chosen = useRef(new Set(selected));
  chosen.current = new Set(selected);
  const [nodes, setNodes] = useState<DiagramFlowNode[]>(base.nodes);
  const [edges, setEdges] = useState<ArrowEdge[]>(base.edges);
  useEffect(() => {
    const chosen = new Set(selected);
    setNodes(base.nodes.map((n) => ({ ...n, selected: chosen.has(n.id) })));
    setEdges(base.edges.map((e) => ({ ...e, selected: chosen.has(e.id) })));
  }, [base, key]);

  const edgeEnds = (id: string) => {
    const e = doc.edges.find((x) => x.id === id);
    return e ? ([e.from, e.to] as [string, string]) : null;
  };
  const absolute = (id: string) => {
    const at = flow.current?.getInternalNode(id)?.internals.positionAbsolute;
    return at ? { id, x: Math.round(at.x), y: Math.round(at.y) } : null;
  };
  // Only the person's own selecting is reported (React Flow's select changes), never the selection
  // the editor pushed into the nodes: reporting both would make the two chase each other.
  const selectionChanges = (changes: readonly { id: string; selected: boolean }[]) => {
    if (!changes.length) return;
    const next = new Set(chosen.current);
    for (const c of changes) {
      if (c.selected) next.add(c.id);
      else next.delete(c.id);
    }
    chosen.current = next;
    onSelected([...next]);
  };
  const connect = (from: string, to: string) => {
    const made = connectOps(doc, from, to);
    if (made) onOps(made.ops, [made.id]);
  };
  const doubleClick = (e: MouseEvent) => {
    if (!(e.target as Element).classList?.contains("react-flow__pane") || !flow.current) return;
    const box = (e.currentTarget as Element).getBoundingClientRect();
    onAddAt(flow.current.screenToFlowPosition({ x: e.clientX, y: e.clientY }), { x: e.clientX - box.left, y: e.clientY - box.top });
  };

  return (
    <div className="dg-editor-canvas" onDoubleClick={doubleClick}>
      <ReactFlow<DiagramFlowNode, ArrowEdge>
        className="dg-canvas editing"
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        connectionMode={ConnectionMode.Loose}
        nodesDraggable
        nodesConnectable
        edgesReconnectable={false}
        elementsSelectable
        deleteKeyCode={null}
        disableKeyboardA11y
        zoomOnDoubleClick={false}
        multiSelectionKeyCode={["Shift", "Meta", "Control"]}
        onNodesChange={(changes: NodeChangeset<DiagramFlowNode>) => {
          setNodes((ns) => changes.applyTo(ns));
          selectionChanges(changes.getByType("select"));
        }}
        onEdgesChange={(changes: EdgeChangeset<ArrowEdge>) => {
          setEdges((es) => changes.applyTo(es));
          selectionChanges(changes.getByType("select"));
        }}
        onNodeDragStop={(_, __, dragged) => {
          const ops = dropOps(doc, dragged.flatMap((n) => absolute(n.id) ?? []));
          if (ops.length) onOps(ops);
        }}
        onConnect={({ source, target }) => connect(source, target)}
        onConnectEnd={(event, state) => {
          // Dropped on a node rather than on one of its handles: connect to that node all the same.
          if (state.isValid || !state.fromNode) return;
          const at = "changedTouches" in event ? event.changedTouches[0] : event;
          const el = at && document.elementFromPoint(at.clientX, at.clientY)?.closest(".react-flow__node-card");
          const to = el?.getAttribute("data-id");
          if (to) connect(state.fromNode.id, to);
        }}
        onNodeDoubleClick={(_, n) => onDoubleClickItem(n.id)}
        onEdgeDoubleClick={(_, e) => onDoubleClickItem(e.id)}
        onInit={(f) => {
          flow.current = f;
          onFlow(f);
          setStarted(true);
        }}
        {...(doc.layout.viewport ? { defaultViewport: doc.layout.viewport } : {})}
        minZoom={0.1}
        maxZoom={2.5}
      >
        <Background gap={20} />
        <Controls showInteractive={false} />
        <MiniMap pannable zoomable nodeClassName={(n) => (n.type === "frame" ? "dg-mini-frame" : "dg-mini-card")} />
        <FocusOn target={focus} seq={focusSeq} started={started} keepViewport={!!doc.layout.viewport} edgeEnds={edgeEnds} />
      </ReactFlow>
    </div>
  );
}

/** The absolute position of a frame on the canvas, as React Flow has it after a resize. */
export function framePosition(flow: Flow | null, id: string): { x: number; y: number } | null {
  const at = flow?.getInternalNode(id)?.internals.positionAbsolute;
  return at ? { x: Math.round(at.x), y: Math.round(at.y) } : null;
}
