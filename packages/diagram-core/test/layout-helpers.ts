// Shared by the layout tests (DIAG-3): building documents and checking boxes.
import { expect } from "vitest";
import { nodeSize, type DiagramDocument, type DiagramEdge, type DiagramGroup, type DiagramLayout, type DiagramNode } from "../src/index.js";

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function diagram(parts: { nodes: DiagramNode[]; edges?: DiagramEdge[]; groups?: DiagramGroup[]; layout?: Partial<DiagramLayout> }): DiagramDocument {
  return {
    format: "scaffold-diagram",
    version: 1,
    nodes: parts.nodes,
    edges: parts.edges ?? [],
    groups: parts.groups ?? [],
    layout: { nodes: {}, groups: {}, edges: {}, ...parts.layout },
  };
}

export const node = (id: string, group?: string): DiagramNode => ({ id, label: id.toUpperCase(), ...(group ? { group } : {}) });
export const edge = (from: string, to: string): DiagramEdge => ({ id: `${from}-${to}`, from, to });

/** A node's box as layout sees it; fails the test if the node has no position. */
export function nodeBox(doc: DiagramDocument, id: string): Box {
  const at = doc.layout.nodes[id];
  expect(at, `node ${id} has a position`).toBeDefined();
  return { x: at!.x, y: at!.y, ...nodeSize(doc.nodes.find((n) => n.id === id)!, doc.layout) };
}

export function groupBox(doc: DiagramDocument, id: string): Box {
  const at = doc.layout.groups[id];
  expect(at, `group ${id} has a frame`).toBeDefined();
  return at!;
}

export function overlap(a: Box, b: Box, gap = 0): boolean {
  return a.x - gap < b.x + b.w && b.x < a.x + a.w + gap && a.y - gap < b.y + b.h && b.y < a.y + a.h + gap;
}

export function inside(inner: Box, outer: Box): boolean {
  return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;
}

/** Every pair of nodes keeps `gap` apart. */
export function expectNoOverlaps(doc: DiagramDocument, gap = 0): void {
  const boxes = doc.nodes.map((n) => [n.id, nodeBox(doc, n.id)] as const);
  for (const [i, [a, ba]] of boxes.entries()) {
    for (const [b, bb] of boxes.slice(i + 1)) expect(overlap(ba, bb, gap), `${a} and ${b} overlap`).toBe(false);
  }
}

/** Every node and nested group sits inside its group's frame. */
export function expectGroupsHoldMembers(doc: DiagramDocument): void {
  for (const n of doc.nodes) if (n.group) expect(inside(nodeBox(doc, n.id), groupBox(doc, n.group)), `${n.id} inside ${n.group}`).toBe(true);
  for (const g of doc.groups) if (g.parent) expect(inside(groupBox(doc, g.id), groupBox(doc, g.parent)), `${g.id} inside ${g.parent}`).toBe(true);
}

/** No node overlaps the frame of a group it isn't in (directly or through a nested group). */
export function expectClearOfOtherFrames(doc: DiagramDocument): void {
  const parent = new Map(doc.groups.map((g) => [g.id, g.parent]));
  for (const n of doc.nodes) {
    const mine = new Set<string>();
    for (let g = n.group; g !== undefined; g = parent.get(g)) mine.add(g);
    for (const g of doc.groups) if (!mine.has(g.id) && doc.layout.groups[g.id]) expect(overlap(nodeBox(doc, n.id), groupBox(doc, g.id)), `${n.id} overlaps ${g.id}`).toBe(false);
  }
}
