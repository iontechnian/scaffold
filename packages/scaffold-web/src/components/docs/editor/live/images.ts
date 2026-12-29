import { Decoration } from "@codemirror/view";
import type { NodeDecorators } from "./decorator";
import { MarkdownWidget } from "./markdown-widget";
import { soleImage } from "./sole-image";

/** An image inside a line of text, drawn in place off the cursor line. One on its own line is a block (embeds.ts). */
export const images: NodeDecorators = {
  Image: (node, cx) => {
    if (soleImage(node.node.parent) || cx.revealed(node.from, node.to)) return false;
    if (cx.state.doc.lineAt(node.from).number !== cx.state.doc.lineAt(node.to).number) return false;
    cx.add(Decoration.replace({ widget: new MarkdownWidget(cx.state.sliceDoc(node.from, node.to), false) }).range(node.from, node.to));
    return false;
  },
};
