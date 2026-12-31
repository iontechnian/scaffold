import type { EditorState } from "@codemirror/state";
import type { SyntaxNode } from "@lezer/common";
import { isTasksInfo, tasksFence } from "../../../../task-blocks";
import type { BlockWidgetSource } from "./block-widgets";
import { MarkdownWidget } from "./markdown-widget";
import { TaskStatusWidget } from "./task-status-widget";

/** Whether a fenced code node is a tasks block (```` ```tasks ````). */
function isTasks(state: EditorState, node: SyntaxNode): boolean {
  const info = node.getChild("CodeInfo");
  return !!info && isTasksInfo(state.sliceDoc(info.from, info.to));
}

/**
 * A fenced block's body: the lines between its fences, without the markers of a list or quote it
 * sits in (each line's first characters up to the opening fence's column, when they are only spaces and `>`).
 */
export function fenceBody(state: EditorState, node: SyntaxNode): string {
  const { doc } = state;
  const first = doc.lineAt(node.from);
  const last = doc.lineAt(node.to);
  const column = node.from - first.from;
  const closing = node.lastChild?.name === "CodeMark" && node.lastChild.from >= last.from && last.number > first.number;
  const lines: string[] = [];
  for (let n = first.number + 1; n <= (closing ? last.number - 1 : last.number); n++) {
    const l = doc.line(n).text;
    lines.push(/^[\s>]*$/.test(l.slice(0, column)) ? l.slice(column) : l);
  }
  return lines.join("\n");
}

/** A tasks block's fence as the server reads it (`fenceBody` in a ```` ```tasks ```` fence). */
export const fenceSource = (state: EditorState, node: SyntaxNode): string => tasksFence(fenceBody(state, node));

/**
 * A ```` ```tasks ```` block (docs.md §10.5, DOCS-21) drawn as its live task list while the cursor is
 * outside it, by the app's `Markdown` (useTaskBlocks), as reading the page shows it; with the cursor
 * in it, its YAML to edit, with a one-line status under it ("7 tasks", or the error with its hint).
 */
export const taskBlocks: BlockWidgetSource = {
  node: "FencedCode",
  widget(state, node) {
    if (!isTasks(state, node)) return null;
    return new MarkdownWidget(state.sliceDoc(state.doc.lineAt(node.from).from, state.doc.lineAt(node.to).to), true);
  },
  revealed: (state, node) => (isTasks(state, node) ? new TaskStatusWidget(fenceSource(state, node)) : null),
};
