import type { DiagramDocument } from "../model/index.js";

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

function push<K>(map: Map<K, string[]>, key: K, value: string): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}
