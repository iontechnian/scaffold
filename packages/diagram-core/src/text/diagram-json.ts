import type { DiagramDocument, DiagramEdge, DiagramGroup, DiagramNode } from "../model/diagram.types.js";
import type { OutlineLinks } from "./outline.js";

/** The document as `get_diagram`'s `json` form returns it: its meaning, without `layout` (diagram.md §5). */
export interface DiagramJson {
  format: DiagramDocument["format"];
  version: DiagramDocument["version"];
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  groups: DiagramGroup[];
}

/**
 * The document without its layout, links shown in their readable form (`task://TASKER-12` rather
 * than the stored `task://tsk_...`), so what an agent reads is what it would type. Pure; the links
 * come described (`describeDiagramLinks`). A link the map lacks is shown as stored.
 */
export function diagramJson(doc: DiagramDocument, links: OutlineLinks = new Map()): DiagramJson {
  const shown = <T extends { links?: string[] }>(item: T): T => (item.links ? { ...item, links: item.links.map((l) => links.get(l)?.shown ?? l) } : { ...item });
  return { format: doc.format, version: doc.version, nodes: doc.nodes.map(shown), edges: doc.edges.map(shown), groups: doc.groups.map((g) => ({ ...g })) };
}
