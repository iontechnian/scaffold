import { sql, type RawBuilder, type SqlBool } from "kysely";

/** At most this many words in a search; the rest are ignored. */
export const MAX_TERMS = 8;
/** Characters of context on each side of a match in a snippet. */
const CONTEXT = 80;
/** A snippet from the start of a page whose title matched but whose content didn't. */
const LEAD = 160;

/** The character `like` wildcards are escaped with: not a backslash, whose meaning differs between dialects. */
const ESCAPE = "!";
const SPECIAL = /[!%_]/g;

/** A search's words: split on whitespace, lowercased, duplicates and extras dropped. */
export function searchTerms(query: string): string[] {
  return [...new Set(query.toLowerCase().split(/\s+/).filter(Boolean))].slice(0, MAX_TERMS);
}

/**
 * `lower(column) like '%term%'` with the term's wildcards escaped: case-insensitive on both
 * dialects (for ASCII letters on SQLite, whose `lower` leaves other letters as they are).
 */
export function containsLower(column: string, term: string): RawBuilder<SqlBool> {
  const pattern = `%${term.toLowerCase().replace(SPECIAL, (c) => ESCAPE + c)}%`;
  return sql<SqlBool>`lower(${sql.ref(column)}) like ${pattern} escape ${sql.lit(ESCAPE)}`;
}

/**
 * Where the search matches in a page: the whole query as a phrase if it occurs (words separated by
 * any whitespace), else the earliest of its words. Case-insensitive; null when nothing matches.
 */
export function firstMatch(content: string, terms: readonly string[]): { index: number; length: number } | null {
  if (!terms.length) return null;
  const phrase = new RegExp(terms.map(escapeRegExp).join("\\s+"), "iu").exec(content);
  if (phrase) return { index: phrase.index, length: phrase[0].length };
  let best: { index: number; length: number } | null = null;
  for (const term of terms) {
    const m = new RegExp(escapeRegExp(term), "iu").exec(content);
    if (m && (!best || m.index < best.index)) best = { index: m.index, length: m[0].length };
  }
  return best;
}

/** A short excerpt around a match, on one line, cut at word boundaries and marked with "…" where cut. */
export function snippet(content: string, match: { index: number; length: number } | null): string | null {
  if (!match) {
    const lead = content.trim();
    if (!lead) return null;
    return oneLine(lead.length > LEAD ? `${cutEnd(lead.slice(0, LEAD))}…` : lead);
  }
  let from = Math.max(0, match.index - CONTEXT);
  let to = Math.min(content.length, match.index + match.length + CONTEXT);
  if (from > 0) {
    const space = content.slice(from, match.index).search(/\s/);
    if (space >= 0) from += space + 1;
  }
  if (to < content.length) {
    const tail = content.slice(match.index + match.length, to);
    const space = tail.search(/\s\S*$/);
    if (space >= 0) to = match.index + match.length + space;
  }
  return `${from > 0 ? "…" : ""}${oneLine(content.slice(from, to))}${to < content.length ? "…" : ""}`;
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
const cutEnd = (text: string) => text.replace(/\s+\S*$/, "");
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
