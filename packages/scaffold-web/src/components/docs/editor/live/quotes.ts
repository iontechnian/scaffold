import { Decoration } from "@codemirror/view";
import type { NodeDecorators } from "./decorator";
import { hidden, pastSpace } from "./hide";

/** Block quotes get a bar beside their lines and lose their `>` off the cursor line; a `---` rule is drawn as a line. */
export const quotes: NodeDecorators = {
  Blockquote: (node, cx) => {
    const { doc } = cx.state;
    for (let n = doc.lineAt(node.from).number; n <= doc.lineAt(node.to).number; n++) cx.add(Decoration.line({ class: "cm-md-quote" }).range(doc.line(n).from));
  },
  QuoteMark: (node, cx) => {
    if (!cx.revealed(node.from, node.to)) cx.add(hidden.range(node.from, pastSpace(cx.state, node.to)));
  },
  HorizontalRule: (node, cx) => {
    if (cx.revealed(node.from, node.to)) return;
    cx.add(Decoration.line({ class: "cm-md-hr" }).range(cx.state.doc.lineAt(node.from).from));
    cx.add(hidden.range(node.from, node.to));
  },
};
