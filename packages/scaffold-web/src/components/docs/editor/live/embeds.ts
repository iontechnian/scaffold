import type { BlockWidgetSource } from "./block-widgets";
import { MarkdownWidget } from "./markdown-widget";
import { soleImage } from "./sole-image";

/**
 * An image or embed on its own line (`![shot](asset://...)`, `![overview](doc://arch/overview)`, an
 * upload's placeholder) drawn as a block: the image, the video player or the diagram, as reading
 * the page shows it. Images inside a line of text are images.ts's.
 */
export const embedBlocks: BlockWidgetSource = {
  node: "Paragraph",
  widget(state, node) {
    const image = soleImage(node);
    return image ? new MarkdownWidget(state.sliceDoc(image.from, image.to), true) : null;
  },
};
