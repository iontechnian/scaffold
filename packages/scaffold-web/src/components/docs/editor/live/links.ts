import { syntaxTree } from "@codemirror/language";
import { Decoration, EditorView } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { followLink } from "../../../../links";
import type { NodeDecorators } from "./decorator";
import { hidden } from "./hide";
import { linkTarget } from "./link-target";

/**
 * Links: off the cursor line `[text](target)` (or a reference link whose definition exists) shows
 * only its text, styled as a link; the target comes back when the cursor is on the line. Bracketed
 * text that names no definition (`[WIP]`) stays text, as reading the page shows it. Ctrl/Cmd-click
 * follows a link (links.ts's table for app links, a new tab otherwise); a plain click puts the
 * cursor there, to edit it.
 */
export const links: NodeDecorators = {
  Link: (node, cx) => {
    if (cx.revealed(node.from, node.to)) return;
    // `[text](url)`, or a reference `[text][ref]`: the second mark closes the text.
    const close = node.node.getChildren("LinkMark")[1];
    if (!close || cx.state.doc.lineAt(node.from).number !== cx.state.doc.lineAt(node.to).number) return;
    const href = linkTarget(cx.state, node.node);
    if (href === null) return;
    cx.add(hidden.range(node.from, node.from + 1));
    if (close.from > node.from + 1) cx.add(Decoration.mark({ class: "cm-md-link", attributes: href ? { "data-href": href, title: href } : {} }).range(node.from + 1, close.from));
    cx.add(hidden.range(close.from, node.to));
  },
};

/** The target of the link at `pos`, if there is one. */
function linkAt(view: EditorView, pos: number): string | null {
  for (let n: SyntaxNode | null = syntaxTree(view.state).resolveInner(pos, 1); n; n = n.parent) {
    if (n.name === "Link") return linkTarget(view.state, n);
  }
  return null;
}

/** Ctrl/Cmd-click on a link follows it. */
export const linkClicks = EditorView.domEventHandlers({
  mousedown(e, view) {
    if (e.button !== 0 || !(e.ctrlKey || e.metaKey)) return false;
    const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
    const href = pos === null ? null : linkAt(view, pos);
    if (!href) return false;
    e.preventDefault();
    if (!followLink(href) && /^https?:\/\//i.test(href)) window.open(href, "_blank", "noopener,noreferrer");
    return true;
  },
});
