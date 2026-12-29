import { Decoration } from "@codemirror/view";
import type { NodeDecorator, NodeDecorators } from "./decorator";
import { hidden, pastSpace } from "./hide";

const heading = (level: number): NodeDecorator => (node, cx) => {
  cx.add(Decoration.line({ class: `cm-md-h cm-md-h${level}` }).range(cx.state.doc.lineAt(node.from).from));
};

/** Headings: the line in the heading's size; `#`s (opening and closing) hidden off the cursor line. */
export const headings: NodeDecorators = {
  ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`ATXHeading${n}`, heading(n)])),
  SetextHeading1: heading(1),
  SetextHeading2: heading(2),
  HeaderMark: (node, cx) => {
    if (!node.node.parent?.name.startsWith("ATX") || cx.revealed(node.from, node.to)) return;
    const line = cx.state.doc.lineAt(node.from);
    // The opening marks take the space after them; closing ones (`## Title ##`) the space before.
    if (node.from === line.from || cx.state.sliceDoc(line.from, node.from).trim() === "") cx.add(hidden.range(node.from, pastSpace(cx.state, node.to)));
    else cx.add(hidden.range(cx.state.sliceDoc(node.from - 1, node.from) === " " ? node.from - 1 : node.from, node.to));
  },
};
