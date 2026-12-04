import type { DiagramDocument } from "../model/index.js";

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

/** The group tree of a document: each group's parent, and the groups and nodes directly in it. */
export class GroupTree {
  readonly parent = new Map<string, string | undefined>();
  private readonly childGroups = new Map<string | undefined, string[]>();
  private readonly childNodes = new Map<string | undefined, string[]>();

  constructor(doc: DiagramDocument) {
    for (const g of doc.groups) {
      this.parent.set(g.id, g.parent);
      push(this.childGroups, g.parent, g.id);
    }
    for (const n of doc.nodes) push(this.childNodes, n.group, n.id);
  }

  groupsIn(group: string | undefined): string[] {
    return this.childGroups.get(group) ?? [];
  }

  nodesIn(group: string | undefined): string[] {
    return this.childNodes.get(group) ?? [];
  }

  /** The group itself and every group around it, innermost first. */
  chain(group: string | undefined): string[] {
    const out: string[] = [];
    for (let g = group; g !== undefined; g = this.parent.get(g)) out.push(g);
    return out;
  }

  /** Every group nested in `group` (itself first), and every node in any of them. */
  subtree(group: string): { groups: string[]; nodes: string[] } {
    const groups = [group];
    const nodes: string[] = [];
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i]!;
      groups.push(...this.groupsIn(g));
      nodes.push(...this.nodesIn(g));
    }
    return { groups, nodes };
  }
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

function push<K>(map: Map<K, string[]>, key: K, value: string): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}
