import type { EditorState } from "@codemirror/state";
import type { SyntaxNode } from "@lezer/common";
import { isMermaidInfo } from "../../../../mermaid-blocks";
import type { BlockWidgetSource } from "./block-widgets";
import { MarkdownWidget } from "./markdown-widget";
import { MermaidPreviewWidget } from "./mermaid-preview-widget";
import { fenceBody } from "./task-blocks";

/** Whether a fenced code node is a Mermaid block (```` ```mermaid ````). */
function isMermaid(state: EditorState, node: SyntaxNode): boolean {
  const info = node.getChild("CodeInfo");
  return !!info && isMermaidInfo(state.sliceDoc(info.from, info.to));
}

/**
 * A ```` ```mermaid ```` block (docs.md §10.5, D101) drawn as its diagram while the cursor is outside
 * it, by the app's `Markdown` (useMermaidBlocks), as reading the page shows it; a click on the
 * diagram puts the cursor in it. With the cursor in it, its source to edit with the live diagram
 * (or Mermaid's message) under it.
 */
export const mermaidBlocks: BlockWidgetSource = {
  node: "FencedCode",
  widget(state, node) {
    if (!isMermaid(state, node)) return null;
    return new MarkdownWidget(state.sliceDoc(state.doc.lineAt(node.from).from, state.doc.lineAt(node.to).to), true);
  },
  revealed: (state, node) => (isMermaid(state, node) ? new MermaidPreviewWidget(fenceBody(state, node).replace(/\n+$/, "")) : null),
};
