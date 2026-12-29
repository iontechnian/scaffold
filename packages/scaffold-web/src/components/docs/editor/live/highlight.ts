import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags } from "@lezer/highlight";

/**
 * The markdown's colours in both modes (styles/live-editor.css sets the sizes): headings bold,
 * emphasis, links in the accent colour, code in the monospace font, syntax marks muted.
 */
export const markdownHighlight = syntaxHighlighting(
  HighlightStyle.define([
    { tag: tags.heading, fontWeight: "650" },
    { tag: tags.emphasis, fontStyle: "italic" },
    { tag: tags.strong, fontWeight: "650" },
    { tag: tags.strikethrough, textDecoration: "line-through" },
    { tag: [tags.link, tags.url], color: "var(--accent)" },
    { tag: tags.monospace, fontFamily: "var(--mono)" },
    { tag: [tags.processingInstruction, tags.meta, tags.contentSeparator], color: "var(--text-3)" },
    { tag: tags.quote, color: "var(--text-2)" },
  ]),
);
