import { overlaps, union, type Rect } from "./rect.js";

/** How far apart the candidate spots are, and how many rings of them are tried before giving up. */
const STEP = 20;
const RINGS = 150;

/**
 * The free spot nearest `target` for a box of `size`: the first position, on a grid of rings
 * around the target and nearest first, where the box keeps `gap` clear of every obstacle. If none
 * of those is free (and passes `accept`, if given), the spot under all the obstacles at the target's x. Deterministic: the same
 * inputs give the same spot.
 */
export function freeSpot(target: { x: number; y: number }, size: { w: number; h: number }, obstacles: Rect[], gap: number, accept: (box: Rect) => boolean = () => true): { x: number; y: number } {
  const fits = (x: number, y: number) => {
    const box = { x, y, w: size.w, h: size.h };
    return !obstacles.some((o) => overlaps(box, o, gap)) && accept(box);
  };
  const tx = Math.round(target.x);
  const ty = Math.round(target.y);
  for (let r = 0; r <= RINGS; r++) {
    for (const [dx, dy] of ring(r)) {
      if (fits(tx + dx * STEP, ty + dy * STEP)) return { x: tx + dx * STEP, y: ty + dy * STEP };
    }
  }
  const all = union(obstacles);
  return { x: tx, y: all ? all.y + all.h + gap : ty };
}

/** The grid offsets at Chebyshev distance `r`, nearest (Euclidean) first, then top to bottom, left to right. */
function ring(r: number): [number, number][] {
  if (r === 0) return [[0, 0]];
  const cells: [number, number][] = [];
  for (let d = -r; d <= r; d++) {
    cells.push([d, -r], [d, r]);
    if (Math.abs(d) !== r) cells.push([-r, d], [r, d]);
  }
  return cells.sort((a, b) => a[0] ** 2 + a[1] ** 2 - (b[0] ** 2 + b[1] ** 2) || a[1] - b[1] || a[0] - b[0]);
}
