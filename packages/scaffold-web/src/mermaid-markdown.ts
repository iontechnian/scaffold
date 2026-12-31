import type { MarkedExtension, Tokens } from "marked";
import { isMermaidInfo, MERMAID_ATTR } from "./mermaid-blocks";

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * A ```` ```mermaid ```` fence (docs.md §10.5, D101) becomes a placeholder `<div data-mermaid>`
 * holding the block's source, shown as code until `useMermaidBlocks` draws the diagram in it, so the
 * page reads sensibly before the library loads (and where it can't). Indented code and other fences stay code.
 */
export const mermaidMarkdown: MarkedExtension = {
  renderer: {
    code(token: Tokens.Code) {
      if (token.codeBlockStyle === "indented" || !isMermaidInfo(token.lang)) return false;
      const source = token.text.replace(/\n+$/, "");
      return `<div class="mermaid-host" ${MERMAID_ATTR}="${escape(source)}"><pre><code>${escape(source)}</code></pre></div>\n`;
    },
  },
};
