import type { DiagramLayout, DiagramNode } from "../model/index.js";

/**
 * The sizes layout works with (decisions.md D52). A node's box is its layout `w`/`h` when the canvas
 * stored them, else an estimate from its label, which the canvas can use as its default node size so
 * what layout reserves is what it draws.
 */
export const NODE_HEIGHT = 56;
export const NODE_MIN_WIDTH = 120;
export const NODE_MAX_WIDTH = 280;
/** Room around a group's members inside its frame; the top holds the group's label. */
export const GROUP_PADDING = { top: 40, right: 20, bottom: 20, left: 20 } as const;
/** The frame of a group with nothing in it. */
export const EMPTY_GROUP = { w: 200, h: 120 } as const;
/** The clearance kept between a placed node or group and everything else. */
export const PLACEMENT_GAP = 20;

/** The box size layout assumes for a node: its stored `w`/`h`, else an estimate from its label. */
export function nodeSize(node: DiagramNode, layout: DiagramLayout): { w: number; h: number } {
  const stored = layout.nodes[node.id];
  const estimate = Math.min(NODE_MAX_WIDTH, Math.max(NODE_MIN_WIDTH, Math.round(node.label.length * 8 + 40)));
  return { w: stored?.w ?? estimate, h: stored?.h ?? NODE_HEIGHT };
}
