import type { EditorState, Range } from "@codemirror/state";
import type { Decoration } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";

/** What a decorator gets: the state, a way to add decorations and whether a range shows its syntax. */
export interface DecorateContext {
  state: EditorState;
  add(range: Range<Decoration>): void;
  /** Whether `from..to` is on a line the cursor is in (see reveal.ts). */
  revealed(from: number, to: number): boolean;
}

/**
 * Decorates one syntax node of the markdown tree (by node name, e.g. `Emphasis`). Returning false
 * skips the node's children. Each piece of the live preview (headings.ts, emphasis.ts, ...) is a
 * table of these, combined in live-preview.ts.
 */
export type NodeDecorator = (node: SyntaxNodeRef, cx: DecorateContext) => void | false;

export type NodeDecorators = Record<string, NodeDecorator>;
