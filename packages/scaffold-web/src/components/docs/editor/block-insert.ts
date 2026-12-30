/** The line holding `at`: its start, its end (before the newline) and its text. */
function lineAt(text: string, at: number) {
  const from = at === 0 ? 0 : text.lastIndexOf("\n", at - 1) + 1;
  const nl = text.indexOf("\n", at);
  const to = nl < 0 ? text.length : nl;
  return { from, to, blank: text.slice(from, to).trim() === "" };
}

/**
 * Where a block (a diagram's embed, DOCS-20) goes in the page's text for a cursor at `at`, as its own
 * paragraph: after the cursor's line when it has text, in place of it when it is blank, with a blank
 * line between it and the text above and below. Replace `from..to` with `insert`; `cursor` is just
 * after the block.
 */
export function blockInsertion(text: string, at: number, block: string): { from: number; to: number; insert: string; cursor: number } {
  const line = lineAt(text, Math.max(0, Math.min(at, text.length)));
  // The lines just before and after where the block goes, if any.
  const prev = line.blank ? (line.from > 0 ? lineAt(text, line.from - 1) : null) : line;
  const next = line.to < text.length ? lineAt(text, line.to + 1) : null;
  const lead = line.blank ? (prev && !prev.blank ? "\n" : "") : "\n\n";
  const trail = next && !next.blank ? "\n" : "";
  const from = line.blank ? line.from : line.to;
  return { from, to: line.to, insert: `${lead}${block}${trail}`, cursor: from + lead.length + block.length };
}
