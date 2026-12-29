import { Decoration } from "@codemirror/view";
import type { NodeDecorators } from "./decorator";
import { hidden } from "./hide";

/**
 * Fenced code blocks: every line on the code background, in the monospace font; off the cursor
 * the fence lines (```` ```ts ````, ```` ``` ````) are emptied, so only the code shows. The block
 * counts as one: the cursor anywhere in it shows both fences.
 */
export const codeBlocks: NodeDecorators = {
  FencedCode: (node, cx) => {
    const { doc } = cx.state;
    const first = doc.lineAt(node.from);
    const last = doc.lineAt(node.to);
    const show = cx.revealed(node.from, node.to);
    for (let n = first.number; n <= last.number; n++) {
      const line = doc.line(n);
      const edge = n === first.number ? " cm-md-codeblock-first" : n === last.number ? " cm-md-codeblock-last" : "";
      cx.add(Decoration.line({ class: `cm-md-codeblock${edge}` }).range(line.from));
    }
    if (!show) {
      if (first.length) cx.add(hidden.range(first.from, first.to));
      const closing = node.node.lastChild;
      if (last.number > first.number && closing?.name === "CodeMark" && closing.from >= last.from && last.length) cx.add(hidden.range(last.from, last.to));
    }
    return false;
  },
};
