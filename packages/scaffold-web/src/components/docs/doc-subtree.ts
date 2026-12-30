import type { DocNode } from "../../api";

/** A doc in a collection's tree (read with archived docs included), with its parent and its descendants. */
export interface DocPlace {
  node: DocNode;
  /** Null at the top level. */
  parent: DocNode | null;
  /** Children, their children, ..., depth first. */
  descendants: DocNode[];
}

/** Every doc under `node`, depth first. */
export function descendantsOf(node: DocNode): DocNode[] {
  return node.children.flatMap((c) => [c, ...descendantsOf(c)]);
}

/** Where the doc with this id is in the tree, or null when it isn't there. */
export function findDoc(tree: DocNode[], id: string, parent: DocNode | null = null): DocPlace | null {
  for (const node of tree) {
    if (node.id === id) return { node, parent, descendants: descendantsOf(node) };
    const inner = findDoc(node.children, id, node);
    if (inner) return inner;
  }
  return null;
}

/** "1 page" or "3 pages": docs of any kind, as the tree calls them pages. */
export const pageCount = (n: number) => (n === 1 ? "1 page" : `${n} pages`);

/** What to call a doc of this kind in a sentence. */
export const docNoun = (kind: string) => (kind === "diagram" ? "diagram" : kind === "file" ? "file" : "page");

/**
 * Whether the open doc (`active`, a slug or id, as the route has it) is the removed doc or under it,
 * so the view has to leave it.
 */
export function showsRemoved(place: DocPlace, active: string | undefined): boolean {
  if (!active) return false;
  return [place.node, ...place.descendants].some((d) => d.slug === active || d.id === active);
}
