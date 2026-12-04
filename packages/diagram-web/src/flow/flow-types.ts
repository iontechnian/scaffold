import type { DiagramPoint } from "@scaffold/diagram-core";
import type { Edge, Node } from "@xyflow/react";

/** A node card's data: what NodeCard draws. */
export type CardData = {
  label: string;
  kind: string | null;
  /** The node has a description or links, so the inspector has more to show: drawn as a dot. */
  more: boolean;
  color: string | null;
};
export type CardNode = Node<CardData, "card">;

/** A group frame's data. */
export type FrameData = { label: string; more: boolean };
export type FrameNode = Node<FrameData, "frame">;

export type DiagramFlowNode = CardNode | FrameNode;

/** An arrow's data: its label, else its kind in muted text, and the waypoints the person added (Q8, D56). */
export type ArrowData = { label: string | null; kind: string | null; points: DiagramPoint[] | null };
export type ArrowEdge = Edge<ArrowData, "arrow">;
