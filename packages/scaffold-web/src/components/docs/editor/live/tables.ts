import type { BlockWidgetSource } from "./block-widgets";
import { MarkdownWidget } from "./markdown-widget";

/** A table drawn as a table while the cursor is outside it; inside, its pipes and dashes to edit. */
export const tableBlocks: BlockWidgetSource = {
  node: "Table",
  widget: (state, node) => new MarkdownWidget(state.sliceDoc(node.from, node.to), true),
};
