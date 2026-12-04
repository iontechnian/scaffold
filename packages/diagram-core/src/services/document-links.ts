import type { Db, LinkRegistry } from "@scaffold/platform-core";
import type { DiagramDocument } from "../model/diagram.types.js";
import { stableLinks } from "./stable-links.js";

/**
 * A whole diagram document's node and edge links in the form to store (`stableLinks`; decisions.md
 * D55), for content written whole with `create_doc` or `update_doc`, which the diagram kind's
 * `storeLinks` runs: the same checks as `edit_diagram`'s ops, naming the node or edge. Returns the
 * document itself when nothing changed, else a copy.
 */
export async function normalizeDiagramLinks(doc: DiagramDocument, links: LinkRegistry, db: Db<any>): Promise<DiagramDocument> {
  const nodes = doc.nodes.filter((n) => n.links?.length);
  const edges = doc.edges.filter((e) => e.links?.length);
  if (!nodes.length && !edges.length) return doc;
  const stable = await stableLinks(
    [...nodes.map((n) => ({ owner: `Node "${n.id}"`, links: n.links! })), ...edges.map((e) => ({ owner: `Edge "${e.id}"`, links: e.links! }))],
    links,
    db,
  );
  const byItem = new Map<object, string[]>();
  [...nodes, ...edges].forEach((item, k) => byItem.set(item, stable[k]!));
  return {
    ...doc,
    nodes: doc.nodes.map((n) => (byItem.has(n) ? { ...n, links: byItem.get(n)! } : n)),
    edges: doc.edges.map((e) => (byItem.has(e) ? { ...e, links: byItem.get(e)! } : e)),
  };
}
