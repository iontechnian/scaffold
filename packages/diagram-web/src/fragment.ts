import { DIAGRAM_ID } from "@scaffold/diagram-core/model/id";
import type { DiagramSelection } from "./selection.js";

/**
 * A `doc://` link's fragment naming one node or arrow of a diagram (`#node=api`, `#edge=web-api`,
 * decisions.md D51), as a selection; null for any other fragment. Groups have no link form.
 */
export function selectionOfFragment(fragment: string | null | undefined): DiagramSelection | null {
  const m = /^(node|edge)=(.+)$/.exec(fragment ?? "");
  return m && DIAGRAM_ID.test(m[2]!) ? { kind: m[1] as "node" | "edge", id: m[2]! } : null;
}

/** The fragment that links to a selection (`node=api`), or null for a group, which has none. */
export function fragmentOfSelection(sel: DiagramSelection | null): string | null {
  return sel && sel.kind !== "group" ? `${sel.kind}=${sel.id}` : null;
}
