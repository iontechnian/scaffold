import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { Facet, StateField, type EditorState, type Range } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet, type WidgetType } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { changesFocus } from "./focus";
import { revealed } from "./reveal";

/**
 * A kind of block the live preview draws in place of its lines while the cursor is outside them
 * (tables.ts, embeds.ts, task-blocks.ts, mermaid-blocks.ts). The way in for more blocks: one file declaring the node it draws and its widget, registered
 * with `blockWidgets.of(...)` in live-preview.ts; nothing else changes.
 */
export interface BlockWidgetSource {
  /** The markdown syntax node it draws (`Table`, `Paragraph`, ...). */
  node: string;
  /** The widget for this node, or null to leave it as text (e.g. a paragraph that isn't only an image). */
  widget(state: EditorState, node: SyntaxNode): WidgetType | null;
  /** While the cursor is in it, a widget under its last line (a tasks block's one-line status), or null for none. */
  revealed?(state: EditorState, node: SyntaxNode): WidgetType | null;
}

export const blockWidgets = Facet.define<BlockWidgetSource>();

/** How long building may wait for the parser, per update, before drawing what's parsed so far. */
const PARSE_BUDGET_MS = 50;

export function buildBlockWidgets(state: EditorState): DecorationSet {
  const sources = state.facet(blockWidgets);
  if (!sources.length) return Decoration.none;
  const tree = ensureSyntaxTree(state, state.doc.length, PARSE_BUDGET_MS) ?? syntaxTree(state);
  const out: Range<Decoration>[] = [];
  tree.iterate({
    enter: (ref) => {
      // Several sources may draw one node (a tasks and a mermaid fence are both FencedCode): the first that answers wins.
      const matching = sources.filter((s) => s.node === ref.name);
      if (!matching.length) return;
      const from = state.doc.lineAt(ref.from).from;
      const to = state.doc.lineAt(ref.to).to;
      if (revealed(state, from, to)) {
        for (const source of matching) {
          const below = source.revealed?.(state, ref.node);
          if (!below) continue;
          out.push(Decoration.widget({ widget: below, block: true, side: 1 }).range(to));
          break;
        }
        return false;
      }
      for (const source of matching) {
        const widget = source.widget(state, ref.node);
        if (!widget) continue;
        out.push(Decoration.replace({ widget, block: true }).range(from, to));
        return false;
      }
    },
  });
  return Decoration.set(out, true);
}

/**
 * The block widgets, from the whole document (a block decoration must come from the state, not a
 * view plugin). Rebuilt when the text, the selection, the focus or the parse changes.
 */
export const blockWidgetField = StateField.define<DecorationSet>({
  create: buildBlockWidgets,
  update(value, tr) {
    if (tr.docChanged || tr.selection || changesFocus(tr.effects) || syntaxTree(tr.startState) !== syntaxTree(tr.state)) return buildBlockWidgets(tr.state);
    return value;
  },
  provide: (f) => EditorView.decorations.from(f),
});
