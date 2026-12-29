import type { EditorState } from "@codemirror/state";
import { focusField } from "./focus";

/**
 * Whether the syntax in `from..to` shows as typed: the editor has focus and a selection (the
 * cursor) touches one of the lines the range spans. Everywhere else the live preview hides the
 * marks and renders the result, the way Obsidian's Live Preview does.
 */
export function revealed(state: EditorState, from: number, to: number): boolean {
  if (!state.field(focusField, false)) return false;
  const start = state.doc.lineAt(from).from;
  const end = state.doc.lineAt(to).to;
  return state.selection.ranges.some((r) => r.from <= end && r.to >= start);
}
