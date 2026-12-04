import type { GroupTree } from "./group-tree.js";
import { GROUP_PADDING, PLACEMENT_GAP } from "./layout-sizes.js";
import { overlaps, union, type Rect } from "./rect.js";

/** The frame a group needs to hold a box: the box with the group's padding around it. */
export function padded(box: Rect): Rect {
  const p = GROUP_PADDING;
  return { x: box.x - p.left, y: box.y - p.top, w: box.w + p.left + p.right, h: box.h + p.top + p.bottom };
}

/**
 * How much placing a box in the innermost group of `chain` (innermost first, as `GroupTree.chain`
 * gives it) would grow frames over things outside them: for each frame in the chain, the nodes and
 * frames outside that group which the grown frame would come within `PLACEMENT_GAP` of and the
 * current frame doesn't. Each outer frame is checked against the grown frame inside it plus its own
 * padding, which is how `placeNew` fits it afterwards. 0 means the frames hold the box already or
 * grow only into free space.
 *
 * The sets and outside lists are built here, once per placed unit, so the returned function (which
 * `freeSpot` calls for every candidate spot) only compares boxes.
 */
export function frameGrowthCost(chain: string[], tree: GroupTree, placed: ReadonlyMap<string, Rect>, frames: Readonly<Record<string, Rect>>): (box: Rect) => number {
  const levels = chain.map((g) => {
    const inside = tree.subtree(g);
    const nodes = new Set(inside.nodes);
    const groups = new Set([...inside.groups, ...tree.chain(g)]);
    const outside: Rect[] = [];
    for (const [n, r] of placed) if (!nodes.has(n)) outside.push(r);
    for (const [o, r] of Object.entries(frames)) if (!groups.has(o)) outside.push(r);
    return { frame: frames[g], outside };
  });
  return (box) => {
    let cost = 0;
    let inner = box;
    for (const { frame, outside } of levels) {
      const need = padded(inner);
      const grown = frame ? union([frame, need])! : need;
      // This frame holds it as it is, so the frames around it (fitted around this one) do too.
      if (frame && same(grown, frame)) break;
      for (const o of outside) if (overlaps(grown, o, PLACEMENT_GAP) && !(frame && overlaps(frame, o, PLACEMENT_GAP))) cost++;
      inner = grown;
    }
    return cost;
  };
}

function same(a: Rect, b: Rect): boolean {
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
}
