import type { DiagramDocument, DiagramLayout } from "../model/diagram.types.js";
import type { DiagramOp, MoveOp } from "./op.types.js";

type Thing = { id: string } & Record<string, unknown>;

/**
 * The ops that turn `from` into `to` (diagram.md §3), so that `applyOps(from, diffOps(from, to))`
 * gives `to`. The canvas uses it for the inverse of an edit (undo and redo: the ops back to the
 * document before it) and for Auto-arrange (the moves to the arranged layout). Pure.
 *
 * Things are matched by id. Removals come first (edges, nodes, then groups, whose members move up
 * and are then set to their group in `to` by the updates), then adds with all their fields, then
 * updates of the fields that differ (null clears), then `move`s for every layout entry that differs.
 * Two things the ops can't express are left as they are: a node or group that has a position in
 * `from` and none in `to` keeps it, and the viewport isn't an op; and something added back goes
 * at the end of its list (the order of things carries no meaning).
 */
export function diffOps(from: DiagramDocument, to: DiagramDocument): DiagramOp[] {
  const ops: DiagramOp[] = [];
  const parts = [
    ["edge", from.edges, to.edges],
    ["node", from.nodes, to.nodes],
    ["group", from.groups, to.groups],
  ] as const;
  for (const [what, a, b] of parts) {
    const kept = new Set(b.map((x) => x.id));
    for (const x of a) if (!kept.has(x.id)) ops.push({ op: `remove_${what}`, id: x.id } as DiagramOp);
  }
  // Adds in the order their references read best (references are checked at the end anyway).
  for (const [what, a, b] of [...parts].reverse()) {
    const had = new Set(a.map((x) => x.id));
    for (const x of b) if (!had.has(x.id)) ops.push({ op: `add_${what}`, ...x } as DiagramOp);
  }
  for (const [what, a, b] of [...parts].reverse()) {
    const before = new Map<string, Thing>(a.map((x) => [x.id, x as unknown as Thing]));
    for (const x of b as readonly unknown[] as Thing[]) {
      const old = before.get(x.id);
      if (!old) continue;
      const changed = fieldChanges(old, x);
      if (Object.keys(changed).length) ops.push({ op: `update_${what}`, id: x.id, ...changed } as DiagramOp);
    }
  }
  ops.push(...layoutMoves(from.layout, to.layout, appliedRemovals(from, to), rerouted(from, to)));
  return ops;
}

/** Edges kept whose ends change: `update_edge` drops their bends, so `to`'s are moved back in. */
function rerouted(from: DiagramDocument, to: DiagramDocument): Set<string> {
  const before = new Map(from.edges.map((e) => [e.id, e]));
  const out = new Set<string>();
  for (const e of to.edges) {
    const old = before.get(e.id);
    if (old && (old.from !== e.from || old.to !== e.to)) out.add(e.id);
  }
  return out;
}

/** The fields of `b` that differ from `a`'s, with null for those `b` lacks. */
function fieldChanges(a: Thing, b: Thing): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (key === "id") continue;
    if (!same(a[key], b[key])) out[key] = b[key] === undefined ? null : b[key];
  }
  return out;
}

/** The layout entries `from` loses through the removals (they go with what is removed). */
function appliedRemovals(from: DiagramDocument, to: DiagramDocument): Set<string> {
  const ids = new Set([...to.nodes, ...to.edges, ...to.groups].map((x) => x.id));
  const gone = new Set<string>();
  for (const x of [...from.nodes, ...from.edges, ...from.groups]) if (!ids.has(x.id)) gone.add(x.id);
  // remove_node also removes its edges, whose entries go with them.
  for (const e of from.edges) if (gone.has(e.from) || gone.has(e.to)) gone.add(e.id);
  return gone;
}

function layoutMoves(a: DiagramLayout, b: DiagramLayout, gone: Set<string>, rerouted: Set<string>): MoveOp[] {
  const moves: MoveOp[] = [];
  const entries = [
    [a.groups, b.groups],
    [a.nodes, b.nodes],
    [a.edges, b.edges],
  ] as const;
  for (const [was, now] of entries) {
    const before = was as Record<string, Record<string, unknown>>;
    const after = now as Record<string, Record<string, unknown>>;
    for (const id of new Set([...Object.keys(before), ...Object.keys(after)])) {
      const old = gone.has(id) ? undefined : rerouted.has(id) && now === b.edges ? withoutPoints(before[id]) : before[id];
      const next = after[id];
      if (!next) {
        // Only an edge's entry can be cleared, field by field; a position can't be taken away.
        if (old && Object.keys(old).length && now === b.edges) moves.push({ op: "move", id, ...Object.fromEntries(Object.keys(old).map((k) => [k, null])) });
        continue;
      }
      const changed = old ? fieldChanges({ id, ...old }, { id, ...next }) : { ...next };
      if (Object.keys(changed).length) moves.push({ op: "move", id, ...changed } as MoveOp);
    }
  }
  return moves;
}

function withoutPoints(entry: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!entry || !("points" in entry)) return entry;
  const { points: _points, ...rest } = entry;
  return rest;
}

function same(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}
