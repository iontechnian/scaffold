import type { DiagramDocument } from "../model/index.js";
import type { GroupTree } from "./group-tree.js";

/**
 * What `placeNew` positions as one piece. A `node` is a new node on its own. A `block` is a new group
 * whose whole contents are new too (its nodes and nested groups have no layout), placed as ELK laid
 * it out, so a group an agent adds with its members arrives as one tidy frame.
 */
export interface PlacementUnit {
  kind: "node" | "block";
  /** The node's id, or the block's (outermost) group id. */
  id: string;
  /** The nodes it places: the node itself, or every node inside the block. */
  nodes: string[];
  /** The groups it places: none for a node, the block's group and every group nested in it. */
  groups: string[];
  /** The group it sits in, outside itself (a node's group; a block's parent group). */
  container: string | undefined;
}

/**
 * The units to place for a document whose layout lacks some nodes or groups, in document order
 * (a block where its first node appears; empty new groups last).
 */
export function placementUnits(doc: DiagramDocument, tree: GroupTree): PlacementUnit[] {
  const laidOut = (id: string) => id in doc.layout.nodes || id in doc.layout.groups;
  const allNew = new Map<string, boolean>();
  const isAllNew = (g: string): boolean => {
    let v = allNew.get(g);
    if (v === undefined) {
      v = !laidOut(g) && tree.nodesIn(g).every((n) => !laidOut(n)) && tree.groupsIn(g).every(isAllNew);
      allNew.set(g, v);
    }
    return v;
  };
  // The outermost all-new group around a node or group, if any.
  const blockOf = (group: string | undefined): string | undefined => tree.chain(group).filter(isAllNew).at(-1);
  const units: PlacementUnit[] = [];
  const blocks = new Set<string>();
  const addBlock = (id: string) => {
    if (blocks.has(id)) return;
    blocks.add(id);
    units.push({ kind: "block", id, ...tree.subtree(id), container: tree.parent.get(id) });
  };
  for (const n of doc.nodes) {
    if (laidOut(n.id)) continue;
    const block = blockOf(n.group);
    if (block) addBlock(block);
    else units.push({ kind: "node", id: n.id, nodes: [n.id], groups: [], container: n.group });
  }
  for (const g of doc.groups) {
    const block = blockOf(g.id);
    if (block) addBlock(block);
  }
  return units;
}
