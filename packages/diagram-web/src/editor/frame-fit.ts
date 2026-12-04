import type { DiagramDocument, MoveOp } from "@scaffold/diagram-core";
import { GROUP_PADDING } from "@scaffold/diagram-core/layout/sizes";
import { nodeBox, union, type Rect } from "./geometry.js";

/**
 * Moves that grow group frames to hold their members (with the label's room at the top), never
 * shrinking one, for the given groups and every group around them, innermost first, so a node
 * dropped near a frame's edge or a new group inside another stays inside its frames. Groups without
 * a frame yet are left to layout.
 */
export function growFrames(doc: DiagramDocument, groups: Iterable<string>): MoveOp[] {
  const work = structuredClone(doc.layout.groups);
  const chain: string[] = [];
  for (const id of groups) {
    for (let g: string | undefined = id; g && !chain.includes(g); g = doc.groups.find((x) => x.id === g)?.parent) chain.push(g);
  }
  // Inner groups first: a parent's members include its child frames as grown.
  const depth = (id: string) => {
    let d = 0;
    for (let g = doc.groups.find((x) => x.id === id); g?.parent; g = doc.groups.find((x) => x.id === g!.parent)) d++;
    return d;
  };
  chain.sort((a, b) => depth(b) - depth(a));
  const moves: MoveOp[] = [];
  for (const id of chain) {
    const frame = work[id];
    if (!frame) continue;
    const members: Rect[] = [
      ...doc.nodes.filter((n) => n.group === id).flatMap((n) => nodeBox(doc, n.id) ?? []),
      ...doc.groups.filter((g) => g.parent === id).flatMap((g) => work[g.id] ?? []),
    ];
    const need = union(members);
    if (!need) continue;
    const x = Math.min(frame.x, need.x - GROUP_PADDING.left);
    const y = Math.min(frame.y, need.y - GROUP_PADDING.top);
    const right = Math.max(frame.x + frame.w, need.x + need.w + GROUP_PADDING.right);
    const bottom = Math.max(frame.y + frame.h, need.y + need.h + GROUP_PADDING.bottom);
    const grown = { x, y, w: right - x, h: bottom - y };
    if (grown.x === frame.x && grown.y === frame.y && grown.w === frame.w && grown.h === frame.h) continue;
    work[id] = grown;
    moves.push({ op: "move", id, ...grown });
  }
  return moves;
}
