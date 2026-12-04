import type { DiagramPoint } from "../model/diagram.types.js";

/**
 * One edit to a diagram document (docs/suite/diagram.md §3, decisions.md D16). Agents and the
 * canvas both change a diagram by sending a list of these, applied in order and atomically
 * (`applyOps`). Fields are flat beside `op`. In the `update_*` ops a field left out stays as it is
 * and `null` clears it (a node's label, and an edge's ends, can be changed but not cleared).
 * `move` is the only op that touches the layout; the others touch only the meaning, except that a
 * removal also removes the removed things' layout.
 */
export type DiagramOp =
  | AddNodeOp
  | UpdateNodeOp
  | RemoveNodeOp
  | AddEdgeOp
  | UpdateEdgeOp
  | RemoveEdgeOp
  | AddGroupOp
  | UpdateGroupOp
  | RemoveGroupOp
  | MoveOp;

/** The op names, in the order the docs list them. */
export const DIAGRAM_OP_NAMES = [
  "add_node",
  "update_node",
  "remove_node",
  "add_edge",
  "update_edge",
  "remove_edge",
  "add_group",
  "update_group",
  "remove_group",
  "move",
] as const;
export type DiagramOpName = (typeof DIAGRAM_OP_NAMES)[number];

/** A new node, without a position: the server places nodes without one (diagram.md §4). */
export interface AddNodeOp {
  op: "add_node";
  id: string;
  label: string;
  kind?: string;
  description?: string;
  links?: string[];
  group?: string;
  tags?: string[];
}

export interface UpdateNodeOp {
  op: "update_node";
  id: string;
  label?: string;
  kind?: string | null;
  description?: string | null;
  links?: string[] | null;
  /** Another group, or null to take the node out of its group. */
  group?: string | null;
  tags?: string[] | null;
}

/** Removes the node, every edge to or from it, and their layout. */
export interface RemoveNodeOp {
  op: "remove_node";
  id: string;
}

export interface AddEdgeOp {
  op: "add_edge";
  id: string;
  from: string;
  to: string;
  label?: string;
  kind?: string;
  description?: string;
  links?: string[];
  bidirectional?: boolean;
}

/** Changing `from` or `to` drops the edge's routed points, which were drawn for the old ends. */
export interface UpdateEdgeOp {
  op: "update_edge";
  id: string;
  from?: string;
  to?: string;
  label?: string | null;
  kind?: string | null;
  description?: string | null;
  links?: string[] | null;
  bidirectional?: boolean | null;
}

export interface RemoveEdgeOp {
  op: "remove_edge";
  id: string;
}

export interface AddGroupOp {
  op: "add_group";
  id: string;
  label: string;
  description?: string;
  parent?: string;
}

export interface UpdateGroupOp {
  op: "update_group";
  id: string;
  label?: string;
  description?: string | null;
  /** Another group, or null to make it top-level. */
  parent?: string | null;
}

/** Removes the group and its layout; its nodes and groups move to its parent group (top level when it has none). */
export interface RemoveGroupOp {
  op: "remove_group";
  id: string;
}

/**
 * Layout only: where a node or group sits and how big it is, a node's colour, an edge's routed
 * points and where its label sits. `id` names a node, group or edge (ids are unique across the
 * three), and only that thing's fields may be given. A node placed for the first time needs `x` and
 * `y`, a group `x`, `y`, `w` and `h`. `null` clears an optional field (a node's size or colour, an
 * edge's points or label position).
 */
export interface MoveOp {
  op: "move";
  id: string;
  x?: number;
  y?: number;
  w?: number | null;
  h?: number | null;
  color?: string | null;
  points?: DiagramPoint[] | null;
  label_at?: number | null;
}
