import type { DiagramDocument, DiagramLayout } from "../model/index.js";
import { elkLayout } from "./elk-graph.js";

/**
 * Lays out the whole diagram afresh: the canvas's Auto-arrange (docs/suite/diagram.md §4), which
 * the person can undo. Every node and group gets a new position, groups are sized to fit their
 * members, and nodes keep their stored size and colour. Edges' stored waypoints are dropped, since
 * they were drawn for the old arrangement; their `label_at` is kept. The viewport is kept. Returns
 * a new document; the meaning (nodes, edges, groups) is the input's, untouched.
 */
export async function autoLayout(doc: DiagramDocument): Promise<DiagramDocument> {
  const boxes = await elkLayout(doc);
  const layout: DiagramLayout = { nodes: {}, groups: {}, edges: {} };
  for (const n of doc.nodes) {
    const box = boxes.get(n.id);
    if (box) layout.nodes[n.id] = { ...doc.layout.nodes[n.id], x: box.x, y: box.y };
  }
  for (const g of doc.groups) {
    const box = boxes.get(g.id);
    if (box) layout.groups[g.id] = box;
  }
  for (const [id, entry] of Object.entries(doc.layout.edges)) {
    if (entry.label_at !== undefined) layout.edges[id] = { label_at: entry.label_at };
  }
  if (doc.layout.viewport) layout.viewport = { ...doc.layout.viewport };
  return { ...doc, layout };
}
