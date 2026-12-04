import type { DiagramPoint } from "@scaffold/diagram-core";

/**
 * The SVG path of an arrow routed through the person's waypoints (Q8, D58): straight segments from
 * the source handle through each point to the target handle, with the label at the middle of the
 * route's length.
 */
export function waypointPath(source: DiagramPoint, points: readonly DiagramPoint[], target: DiagramPoint): { path: string; label: DiagramPoint } {
  const all = [source, ...points, target];
  const path = all.map((p, i) => `${i ? "L" : "M"} ${p.x} ${p.y}`).join(" ");
  const lengths = all.slice(1).map((p, i) => Math.hypot(p.x - all[i]!.x, p.y - all[i]!.y));
  let left = lengths.reduce((s, l) => s + l, 0) / 2;
  for (let i = 0; i < lengths.length; i++) {
    const l = lengths[i]!;
    if (left <= l || i === lengths.length - 1) {
      const t = l ? Math.min(1, left / l) : 0;
      const a = all[i]!;
      const b = all[i + 1]!;
      return { path, label: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t } };
    }
    left -= l;
  }
  return { path, label: source };
}

/**
 * Where a new waypoint goes on a route: the middle of its longest segment, so "Add a bend" always
 * has room to drag. `ends` are the centres of the arrow's two nodes.
 */
export function insertWaypoint(ends: [DiagramPoint, DiagramPoint], points: readonly DiagramPoint[]): DiagramPoint[] {
  const all = [ends[0], ...points, ends[1]];
  let best = 0;
  let bestLength = -1;
  for (let i = 0; i < all.length - 1; i++) {
    const l = Math.hypot(all[i + 1]!.x - all[i]!.x, all[i + 1]!.y - all[i]!.y);
    if (l > bestLength) (best = i), (bestLength = l);
  }
  const mid = { x: Math.round((all[best]!.x + all[best + 1]!.x) / 2), y: Math.round((all[best]!.y + all[best + 1]!.y) / 2) };
  return [...points.slice(0, best), mid, ...points.slice(best)];
}
