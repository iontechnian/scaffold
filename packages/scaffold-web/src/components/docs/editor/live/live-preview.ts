import type { Extension } from "@codemirror/state";
import { blockWidgetField, blockWidgets } from "./block-widgets";
import { codeBlocks } from "./code-blocks";
import { emphasis } from "./emphasis";
import { embedBlocks } from "./embeds";
import { headings } from "./headings";
import { images } from "./images";
import { inlineDecorations } from "./inline-decorations";
import { linkClicks, links } from "./links";
import { lists } from "./lists";
import { mermaidBlocks } from "./mermaid-blocks";
import { quotes } from "./quotes";
import { tableBlocks } from "./tables";
import { taskBlocks } from "./task-blocks";

/** Every in-line decorator, by syntax node; one entry per piece of the preview. */
export const liveDecorators = { ...headings, ...emphasis, ...links, ...lists, ...codeBlocks, ...quotes, ...images };

/**
 * Obsidian-style Live Preview (DOCS-16): markdown renders in place and the raw syntax shows only
 * on the line or block the cursor is in. The text itself is never rewritten; these are only
 * decorations, so source mode (none of this) shows the same bytes. The focus field it relies on is
 * part of the editor's base setup (LiveEditor), so it survives switching modes.
 */
export function livePreview(): Extension {
  return [inlineDecorations(liveDecorators), blockWidgets.of(tableBlocks), blockWidgets.of(embedBlocks), blockWidgets.of(taskBlocks), blockWidgets.of(mermaidBlocks), blockWidgetField, linkClicks];
}
