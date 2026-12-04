/**
 * The diagram document (docs/suite/diagram.md §2): what a doc of kind `diagram` holds as its JSON
 * content. Meaning (nodes, edges, groups) and layout are kept apart (decisions.md D15): agents read
 * and write the meaning, the canvas writes `layout`, and neither has to touch the other's part.
 */
export interface DiagramDocument {
  format: typeof DIAGRAM_FORMAT;
  version: typeof DIAGRAM_VERSION;
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  groups: DiagramGroup[];
  layout: DiagramLayout;
}

/** The `format` every diagram document carries. */
export const DIAGRAM_FORMAT = "scaffold-diagram";
/** The document version this code writes; older ones are migrated on read (`diagram.migrate.ts`). */
export const DIAGRAM_VERSION = 1;

export interface DiagramNode {
  /** Short, readable, unique in the diagram ("api", "web", "db"). Agents choose them. */
  id: string;
  /** Shown on the node. */
  label: string;
  /** Free text with suggestions: service, database, queue, ui, external, actor, process, note. */
  kind?: string;
  /** Markdown: what it is, what it owns, why it exists. */
  description?: string;
  /** Links (platform.md §5): `file://packages/scaffold-server`, `doc://arch/auth`, `task://TASKER-40`. */
  links?: string[];
  /** The id of the group it sits in. */
  group?: string;
  tags?: string[];
}

export interface DiagramEdge {
  id: string;
  /** Node id. */
  from: string;
  /** Node id. */
  to: string;
  /** Shown on the arrow: "HTTP /api", "writes", "publishes order.created". */
  label?: string;
  /** calls, reads, writes, publishes, depends_on, contains, flows_to. */
  kind?: string;
  /** Markdown. */
  description?: string;
  links?: string[];
  bidirectional?: boolean;
}

/** A frame around nodes: a package, a deployment, a trust boundary. */
export interface DiagramGroup {
  id: string;
  label: string;
  description?: string;
  /** The id of the group it sits in. */
  parent?: string;
}

export interface DiagramPoint {
  x: number;
  y: number;
}

/** The canvas's part, keyed by node, group and edge id. Agents never need to read it. */
export interface DiagramLayout {
  nodes: Record<string, { x: number; y: number; w?: number; h?: number; color?: string }>;
  groups: Record<string, { x: number; y: number; w: number; h: number }>;
  edges: Record<string, { points?: DiagramPoint[]; label_at?: number }>;
  viewport?: { x: number; y: number; zoom: number };
}
