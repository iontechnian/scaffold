import type { DiagramDocument, DiagramLayout } from "../model/index.js";
import { elkLayout } from "./elk-graph.js";
import { frameGrowthCost, padded } from "./frame-growth.js";
import { freeSpot } from "./free-spot.js";
import { GroupTree } from "./group-tree.js";
import { GROUP_PADDING, nodeSize, PLACEMENT_GAP } from "./layout-sizes.js";
import { placementUnits, type PlacementUnit } from "./placement-units.js";
import { union, type Rect } from "./rect.js";

/**
 * Gives a position to every node and group the layout lacks, without moving anything that has one
 * (docs/suite/diagram.md §4, decisions.md D17 and D52). ELK lays out the whole diagram; each new node
 * (or new group with all-new contents) is then put where ELK put it relative to the neighbours it
 * is connected to, as they stand in the person's layout, and moved to the nearest spot that keeps
 * clear of the nodes and of frames of groups it isn't in, where growing its groups' frames covers
 * nothing new (or, for a boxed-in group, as little as can be found nearby). Frames of groups that
 * gained members grow to hold them (never shrink); a new group that holds laid-out members is sized
 * to fit them, and the frames around it grow to hold it. Existing node positions and sizes, edge
 * entries and the viewport are never changed. Returns the input itself when nothing lacks a
 * position, else a new document that shares no objects with the input.
 */
export async function placeNew(doc: DiagramDocument): Promise<DiagramDocument> {
  const tree = new GroupTree(doc);
  const units = placementUnits(doc, tree);
  const unframed = doc.groups.filter((g) => !(g.id in doc.layout.groups));
  if (units.length === 0 && unframed.length === 0) return doc;

  const elk = await elkLayout(doc);
  const elkBox = (id: string): Rect => elk.get(id) ?? { x: 0, y: 0, w: 0, h: 0 };
  // A deep copy, so a caller changing the result (the canvas, an undo copy) never changes the input.
  const out = structuredClone(doc);
  const layout: DiagramLayout = out.layout;
  const placed = new Map<string, Rect>();
  for (const n of doc.nodes) {
    const at = doc.layout.nodes[n.id];
    if (at) placed.set(n.id, { x: at.x, y: at.y, ...nodeSize(n, doc.layout) });
  }
  // Where the person's layout sits relative to ELK's, on average: for units with nothing to anchor to.
  const drift = average([...placed].map(([id, r]) => ({ x: r.x - elkBox(id).x, y: r.y - elkBox(id).y })));
  const neighbours = new Map<string, string[]>();
  const link = (a: string, b: string) => {
    const list = neighbours.get(a);
    if (list) list.push(b);
    else neighbours.set(a, [b]);
  };
  for (const e of doc.edges) {
    link(e.from, e.to);
    link(e.to, e.from);
  }
  const blockGroups = new Set(units.flatMap((u) => (u.kind === "block" ? u.groups : [])));
  // A frame fits its members: it grows to hold them (never shrinks), and a new group gets one around them.
  const fit = (g: string) => {
    if (blockGroups.has(g)) return;
    const members = union([...tree.nodesIn(g).map((n) => placed.get(n)), ...tree.groupsIn(g).map((c) => layout.groups[c])].filter((r) => r !== undefined));
    if (!members) return;
    const current = layout.groups[g];
    layout.groups[g] = current ? union([current, padded(members)])! : padded(members);
  };
  // New groups around laid-out members get their frames first, and the frames around them grow to
  // hold them, innermost first, so new nodes keep clear of all of them.
  const refit = new Set(unframed.filter((g) => !blockGroups.has(g.id)).flatMap((g) => tree.chain(g.id)));
  for (const g of [...refit].sort((a, b) => tree.chain(b).length - tree.chain(a).length)) fit(g);

  const remaining = [...units];
  while (remaining.length > 0) {
    // Units connected to something already placed go first, so a chain of new nodes grows from the layout.
    const anchorsOf = (u: PlacementUnit) => u.nodes.flatMap((m) => (neighbours.get(m) ?? []).filter((a) => placed.has(a) && !u.nodes.includes(a)).map((a) => ({ m, a })));
    const index = Math.max(0, remaining.findIndex((u) => anchorsOf(u).length > 0));
    const unit = remaining.splice(index, 1)[0]!;
    const box = elkBox(unit.id);
    const anchors = anchorsOf(unit);
    let target = anchors.length > 0 ? average(anchors.map(({ a }) => ({ x: placed.get(a)!.x + box.x - elkBox(a).x, y: placed.get(a)!.y + box.y - elkBox(a).y }))) : { x: box.x + drift.x, y: box.y + drift.y };
    const around = tree.chain(unit.container);
    const frame = around.map((g) => layout.groups[g]).find((f) => f !== undefined);
    if (frame) target = insideFrame(target, box, frame);
    const obstacles = [...placed.values(), ...Object.entries(layout.groups).filter(([g]) => !around.includes(g)).map(([, f]) => f)];
    const spot = freeSpot(target, box, obstacles, PLACEMENT_GAP, frameGrowthCost(around, tree, placed, layout.groups));
    const dx = spot.x - box.x;
    const dy = spot.y - box.y;
    for (const id of unit.nodes) {
      const r = elkBox(id);
      placed.set(id, { ...r, x: r.x + dx, y: r.y + dy });
      layout.nodes[id] = { x: r.x + dx, y: r.y + dy };
    }
    for (const id of unit.groups) {
      const r = elkBox(id);
      layout.groups[id] = { ...r, x: r.x + dx, y: r.y + dy };
    }
    // The frames around it grow now, innermost first, so the next units keep clear of them.
    for (const g of around) fit(g);
  }
  return out;
}

/** Moves a box's target inside a frame's padding where it fits, so a new member starts out in its group. */
function insideFrame(target: { x: number; y: number }, size: { w: number; h: number }, frame: Rect): { x: number; y: number } {
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, Math.max(lo, hi)));
  return {
    x: clamp(target.x, frame.x + GROUP_PADDING.left, frame.x + frame.w - GROUP_PADDING.right - size.w),
    y: clamp(target.y, frame.y + GROUP_PADDING.top, frame.y + frame.h - GROUP_PADDING.bottom - size.h),
  };
}

function average(points: { x: number; y: number }[]): { x: number; y: number } {
  if (points.length === 0) return { x: 0, y: 0 };
  return { x: points.reduce((s, p) => s + p.x, 0) / points.length, y: points.reduce((s, p) => s + p.y, 0) / points.length };
}
