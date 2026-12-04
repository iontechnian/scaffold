import { overlaps, union, type Rect } from "./rect.js";

/** How far apart the candidate spots are, and how many rings of them are tried before giving up. */
const STEP = 20;
const RINGS = 150;
/** Once a spot clear of obstacles is found that has a cost, how many more rings are searched for a cheaper one. */
const FALLBACK_RINGS = 50;

/**
 * The spot nearest `target` for a box of `size` that keeps `gap` clear of every obstacle and costs
 * nothing (`cost`, for instance frames a placement would grow over something, is 0): the first
 * such position on a grid of rings around the target, nearest first. When the spots clear of
 * obstacles all have a cost (a group boxed in by its neighbours), the cheapest one found within
 * `FALLBACK_RINGS` rings of the first of them, nearest first among equals, rather than one far away
 * that would cost more. If nothing is clear of obstacles at all, the spot under all of them at the
 * target's x. Deterministic: the same inputs give the same spot.
 */
export function freeSpot(target: { x: number; y: number }, size: { w: number; h: number }, obstacles: Rect[], gap: number, cost: (box: Rect) => number = () => 0): { x: number; y: number } {
  const tx = Math.round(target.x);
  const ty = Math.round(target.y);
  let best: { x: number; y: number; cost: number } | undefined;
  let firstRing = 0;
  for (let r = 0; r <= RINGS && !(best && r > firstRing + FALLBACK_RINGS); r++) {
    for (const [dx, dy] of ring(r)) {
      const box = { x: tx + dx * STEP, y: ty + dy * STEP, w: size.w, h: size.h };
      if (obstacles.some((o) => overlaps(box, o, gap))) continue;
      const c = cost(box);
      if (c === 0) return { x: box.x, y: box.y };
      if (!best) firstRing = r;
      if (!best || c < best.cost) best = { x: box.x, y: box.y, cost: c };
    }
  }
  if (best) return { x: best.x, y: best.y };
  const all = union(obstacles);
  return { x: tx, y: all ? all.y + all.h + gap : ty };
}

const rings: [number, number][][] = [];

/** The grid offsets at Chebyshev distance `r`, nearest (Euclidean) first, then top to bottom, left to right. */
function ring(r: number): [number, number][] {
  const known = rings[r];
  if (known) return known;
  const cells: [number, number][] = [];
  if (r === 0) cells.push([0, 0]);
  for (let d = -r; d <= r && r > 0; d++) {
    cells.push([d, -r], [d, r]);
    if (Math.abs(d) !== r) cells.push([-r, d], [r, d]);
  }
  cells.sort((a, b) => a[0] ** 2 + a[1] ** 2 - (b[0] ** 2 + b[1] ** 2) || a[1] - b[1] || a[0] - b[0]);
  rings[r] = cells;
  return cells;
}
