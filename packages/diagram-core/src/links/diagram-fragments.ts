import type { DocFragment } from "@scaffold/docs-core";
import type { DiagramDocument } from "../model/diagram.types.js";

/**
 * The `#node=` and `#edge=` fragments of `doc://` links to a diagram (docs/suite/diagram.md §5), so
 * a task, a comment or another diagram can point at one node or arrow: `doc://arch/overview#node=api`.
 * Docs' `doc://` resolver calls this through the `diagram` kind (`DocKind.fragments`), once per
 * linked diagram. A node link is described by the node's label, an edge link by its label or, without
 * one, "From -> To" with its nodes' labels. Ids match exactly (they are case-sensitive). A fragment
 * of another form, or an id the diagram lacks, is a missing object. `doc` is null when the stored
 * content can't be read, and then every fragment is missing.
 */
export function diagramFragments(doc: DiagramDocument | null): (fragment: string) => DocFragment | null {
  if (!doc) return () => null;
  const nodes = new Map(doc.nodes.map((n) => [n.id, n]));
  const edges = new Map(doc.edges.map((e) => [e.id, e]));
  return (fragment) => {
    const m = /^(node|edge)=(.+)$/.exec(fragment);
    if (!m) return null;
    const [, what, id] = m as unknown as [string, "node" | "edge", string];
    if (what === "node") {
      const node = nodes.get(id);
      return node ? { fragment, kind: "diagram-node", title: node.label } : null;
    }
    const edge = edges.get(id);
    if (!edge) return null;
    const title = edge.label || `${nodes.get(edge.from)?.label ?? edge.from} -> ${nodes.get(edge.to)?.label ?? edge.to}`;
    return { fragment, kind: "diagram-edge", title };
  };
}
