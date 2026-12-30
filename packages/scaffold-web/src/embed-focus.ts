import { createContext } from "react";

/**
 * The diagram block a deep link opened the page at (`block=doc_x:node=api`, DOCS-20), given by
 * MarkdownPage to the embeds it draws (`useDocEmbeds`), so that block's diagram selects and centres
 * the node.
 */
export const EmbedFocus = createContext<{ block: string; fragment: string | null } | null>(null);
