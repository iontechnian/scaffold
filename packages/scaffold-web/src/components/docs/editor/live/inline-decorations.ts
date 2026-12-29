import { syntaxTree } from "@codemirror/language";
import type { EditorState, Range } from "@codemirror/state";
import { Decoration, ViewPlugin, type DecorationSet, type EditorView, type ViewUpdate } from "@codemirror/view";
import type { DecorateContext, NodeDecorators } from "./decorator";
import { changesFocus } from "./focus";
import { revealed } from "./reveal";

/** The decorations `decorators` give the markdown tree in `ranges` (the visible part of the page). */
export function buildInlineDecorations(state: EditorState, ranges: readonly { from: number; to: number }[], decorators: NodeDecorators): DecorationSet {
  const out: Range<Decoration>[] = [];
  const cx: DecorateContext = { state, add: (r) => out.push(r), revealed: (from, to) => revealed(state, from, to) };
  const tree = syntaxTree(state);
  for (const { from, to } of ranges) tree.iterate({ from, to, enter: (node) => decorators[node.name]?.(node, cx) });
  return Decoration.set(out, true);
}

/**
 * The in-line part of the live preview: marks hidden and text styled within lines, for the
 * visible part of the page only. Rebuilt when the text, the selection, the focus, the scroll or
 * the parse changes.
 */
export const inlineDecorations = (decorators: NodeDecorators) =>
  ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = buildInlineDecorations(view.state, view.visibleRanges, decorators);
      }
      update(u: ViewUpdate) {
        const focus = u.transactions.some((tr) => changesFocus(tr.effects));
        if (u.docChanged || u.selectionSet || u.viewportChanged || focus || syntaxTree(u.startState) !== syntaxTree(u.state)) {
          this.decorations = buildInlineDecorations(u.state, u.view.visibleRanges, decorators);
        }
      }
    },
    { decorations: (p) => p.decorations },
  );
