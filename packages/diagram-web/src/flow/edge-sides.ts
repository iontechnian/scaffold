/** A box on the canvas, in absolute diagram coordinates. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Side = "top" | "right" | "bottom" | "left";

/**
 * Which sides of its two nodes an arrow leaves and enters by: the facing sides along the axis the
 * nodes are further apart on, so an arrow to a node above leaves from the top rather than looping
 * round. Layout runs top to bottom (D52 (3)), so most arrows go bottom to top.
 */
export function edgeSides(from: Box, to: Box): { source: Side; target: Side } {
  const dx = to.x + to.w / 2 - (from.x + from.w / 2);
  const dy = to.y + to.h / 2 - (from.y + from.h / 2);
  if (Math.abs(dy) >= Math.abs(dx)) return dy >= 0 ? { source: "bottom", target: "top" } : { source: "top", target: "bottom" };
  return dx >= 0 ? { source: "right", target: "left" } : { source: "left", target: "right" };
}
