/**
 * The link syntax of a Mermaid flowchart (decisions.md D56), shared by the statement splitter
 * (`mermaid-statements.ts`) and the import (`mermaid.import.ts`), so both agree where an inline
 * label (`-- label -->`) starts and ends.
 */

/** An end marker after a line of dashes or equals: an arrowhead, or a circle/cross not followed by more of an id. */
const END = "(>|[xo](?![A-Za-z0-9_]))?";

/** A link without an inline label: `-->`, `---`, `==>`, `-.->`, `<-->`, ... */
export const PLAIN_LINK = new RegExp(`^(<)?(?:-{2,}|={2,}|-\\.+-)${END}`);

/** The opening of a link with its label inline (`-- label -->`), and what closes it (sticky: tried at one position). */
export const TEXT_LINKS: { open: RegExp; close: RegExp }[] = [
  { open: /^(<)?--(?=\s)/, close: new RegExp(`-{2,}${END}`, "y") },
  { open: /^(<)?==(?=\s)/, close: new RegExp(`={2,}${END}`, "y") },
  { open: /^(<)?-\.(?=\s)/, close: new RegExp(`\\.+-${END}`, "y") },
];

/** Where an inline label's closing arrow is in `s`, searching from `from` and skipping quoted text. */
export interface InlineClose {
  /** Where the closing arrow starts. */
  index: number;
  /** Just after it. */
  end: number;
  /** Its end marker (`>`, `x`, `o`), if any. */
  marker?: string;
}

export function findInlineClose(s: string, from: number, close: RegExp): InlineClose | null {
  let quoted = false;
  for (let j = from; j < s.length; j++) {
    if (s[j] === '"') quoted = !quoted;
    if (quoted) continue;
    close.lastIndex = j;
    const m = close.exec(s);
    if (m) return { index: j, end: j + m[0].length, ...(m[1] ? { marker: m[1] } : {}) };
  }
  return null;
}

/**
 * When a link with an inline label opens at `i` (`-- `, `== `, `-. `, with or without a leading
 * "<"), where the whole link ends; else null. A position inside a longer run of dashes isn't an opening.
 */
export function inlineLinkEnd(s: string, i: number): number | null {
  if (i > 0 && "-=.<".includes(s[i - 1]!)) return null;
  const rest = s.slice(i);
  for (const t of TEXT_LINKS) {
    const m = t.open.exec(rest);
    if (!m) continue;
    const close = findInlineClose(s, i + m[0].length, t.close);
    return close ? close.end : null;
  }
  return null;
}
