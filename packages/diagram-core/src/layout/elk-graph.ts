import type { ElkNode } from "elkjs/lib/elk.bundled.js";
import type { DiagramDocument } from "../model/index.js";
import { elk } from "./elk.js";
import { EMPTY_GROUP, GROUP_PADDING, nodeSize } from "./layout-sizes.js";
import type { Rect } from "./rect.js";

/** Not a valid diagram id (they start with a letter or digit), so it never meets one. */
const ROOT = "__root";

/** ELK's layered algorithm, top to bottom, with groups laid out as nested boxes in one pass. */
const SPACING = {
  "elk.algorithm": "layered",
  "elk.direction": "DOWN",
  "elk.spacing.nodeNode": "40",
  "elk.layered.spacing.nodeNodeBetweenLayers": "60",
  "elk.spacing.componentComponent": "60",
};
const ROOT_OPTIONS = { ...SPACING, "elk.hierarchyHandling": "INCLUDE_CHILDREN", "elk.padding": "[top=0,left=0,bottom=0,right=0]" };
const p = GROUP_PADDING;
const GROUP_OPTIONS = {
  ...SPACING,
  "elk.padding": `[top=${p.top},left=${p.left},bottom=${p.bottom},right=${p.right}]`,
  "elk.nodeSize.constraints": "MINIMUM_SIZE",
  "elk.nodeSize.minimum": `(${EMPTY_GROUP.w},${EMPTY_GROUP.h})`,
};

/**
 * Lays out the whole diagram with ELK, ignoring any stored positions (node sizes are kept), and
 * returns every node's and group's box in absolute coordinates, rounded to whole units. Groups come
 * out sized to fit their members. Pure apart from ELK's engine, which keeps no state between runs.
 */
export async function elkLayout(doc: DiagramDocument): Promise<Map<string, Rect>> {
  const containers = new Map<string, ElkNode[]>([[ROOT, []]]);
  for (const g of doc.groups) containers.set(g.id, []);
  const childrenOf = (parent: string | undefined) => containers.get(parent ?? ROOT) ?? [];
  for (const g of doc.groups) childrenOf(g.parent).push({ id: g.id, layoutOptions: GROUP_OPTIONS, children: containers.get(g.id) });
  for (const n of doc.nodes) {
    const { w, h } = nodeSize(n, doc.layout);
    childrenOf(n.group).push({ id: n.id, width: w, height: h });
  }
  const graph: ElkNode = {
    id: ROOT,
    layoutOptions: ROOT_OPTIONS,
    children: containers.get(ROOT),
    edges: doc.edges.map((e) => ({ id: e.id, sources: [e.from], targets: [e.to] })),
  };
  const result = await elk().layout(graph);
  const boxes = new Map<string, Rect>();
  const walk = (node: ElkNode, ox: number, oy: number) => {
    for (const child of node.children ?? []) {
      const x = ox + (child.x ?? 0);
      const y = oy + (child.y ?? 0);
      boxes.set(child.id, { x: Math.round(x), y: Math.round(y), w: Math.round(child.width ?? 0), h: Math.round(child.height ?? 0) });
      walk(child, x, y);
    }
  };
  walk(result, 0, 0);
  return boxes;
}
