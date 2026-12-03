/**
 * Text edits the doc editor makes for uploads: a placeholder goes in at the cursor while a file
 * uploads, and becomes `![name](asset://...)` when it's done (or goes away if it fails). The
 * placeholder's `uploading:<key>` link renders as a muted "Uploading ..." label (markdown-links.ts),
 * and Save waits for uploads and strips any placeholder left over (`stripPlaceholders`), so a
 * placeholder is never saved.
 */

/** Escapes what would end or break a link's text. */
const altText = (name: string) => name.replace(/\.[A-Za-z0-9]+$/, "").replace(/[[\]\\]/g, "\\$&").replace(/\s+/g, " ").trim() || "file";

export const placeholder = (key: string, name: string) => `![Uploading ${altText(name)}…](uploading:${key})`;

/**
 * An uploaded file as markdown, its text from the filename: images and videos embedded
 * (`![shot-before](asset://ast_...)`), other files (a PDF, a log) as a link to them.
 */
export const assetMarkdown = (name: string, uri: string, mediaType: string) => `${/^(image|video)\//.test(mediaType) ? "!" : ""}[${altText(name)}](${uri})`;

/** `insert` in place of `text`'s `start..end` selection, and the cursor after it. */
export function insertAt(text: string, start: number, end: number, insert: string): { text: string; cursor: number } {
  return { text: text.slice(0, start) + insert + text.slice(end), cursor: start + insert.length };
}

/**
 * The text with the placeholder for `key` replaced (by "" to remove it). Unchanged if the person has
 * since deleted or edited the placeholder.
 */
export function replacePlaceholder(text: string, key: string, replacement: string): string {
  const re = new RegExp(`!\\[[^\\]\\n]*\\]\\(uploading:${key.replace(/\W/g, "")}\\)`);
  return text.replace(re, () => replacement);
}

/** Every upload placeholder, whatever its key. */
const anyPlaceholder = /!\[[^\]\n]*\]\(uploading:\w+\)/g;

/** Whether the text still holds an upload placeholder. */
export const hasPlaceholder = (text: string) => new RegExp(anyPlaceholder.source).test(text);

/**
 * The text without upload placeholders: the last guard before a save, for one whose upload no
 * longer runs (Save waits for the ones that do).
 */
export const stripPlaceholders = (text: string) => text.replace(anyPlaceholder, "");
