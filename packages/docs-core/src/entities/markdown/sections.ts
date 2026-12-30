import { notFound } from "@scaffold/platform-core";
import type { OutlineBlockDTO } from "../block/block.dto.js";
import { slugify, uniqueSlug } from "../doc/slug.js";

/**
 * A markdown page's sections (docs/suite/docs.md §5, decisions.md D11): each heading starts one,
 * which runs to the next heading of the same or a higher level, so a section holds its subsections.
 * Offsets are string indices into the content.
 */
export interface Section {
  /** The heading's slug, unique in the page: `-2`, `-3`, ... are added to repeats. */
  slug: string;
  /** The heading's text, without its `#` marks or setext underline, and with link targets dropped. */
  title: string;
  /** 1 to 6 (`#` to `######`; a setext `===` underline is 1, `---` is 2). */
  level: number;
  /** Where the section starts: its heading's first line. */
  start: number;
  /** Where it ends (exclusive): the next heading of the same or a higher level, or the end of the page. */
  end: number;
}

/** One entry of `get_doc`'s outline. */
export interface OutlineEntry {
  slug: string;
  title: string;
  level: number;
  /** The section's length in characters, subsections included. */
  size: number;
  /** The blocks directly in this section (not its subsections'), each as one line (docs.md §10.3). */
  blocks?: OutlineBlockDTO[];
}

/** One section as `get_doc` with `section` returns it. */
export interface SectionDTO extends OutlineEntry {
  /** The section's markdown, from its heading line to the next heading of the same or a higher level. */
  content: string;
}

const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const ATX = /^ {0,3}(#{1,6})(?:[ \t]+(.*))?$/;
const SETEXT = /^ {0,3}(=+|-+)[ \t]*$/;
const THEMATIC_BREAK = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const INDENTED_CODE = /^(?: {4}|\t)/;
/** A paragraph starting like this is a list item or a quote, and a `---` after it is not a setext underline. */
const NOT_SETEXT_PARAGRAPH = /^ {0,3}(?:[-+*]|\d{1,9}[.)]|>)(?:[ \t]|$)/;
/** A heading slug when its text has no letters or digits (e.g. "## ???"). */
const NO_TEXT = "section";

/**
 * Parses the headings of a markdown page into sections. Follows CommonMark where it matters for
 * headings: fenced code blocks (``` and ~~~, closed by a fence of the same character at least as
 * long) and indented code hide `#` lines; ATX headings take up to three spaces of indent and drop a
 * closing `#` sequence; a setext underline (`===`, `---`) turns the paragraph above it, every line of
 * it, into a heading, while a `---` after a blank line, a list item or a quote is not one. HTML
 * comment blocks are skipped too. Other HTML blocks and front matter are read as text.
 */
export function parseSections(md: string): Section[] {
  const { headings } = scan(md);
  const taken = new Set<string>();
  return headings.map((h, i) => {
    const next = headings.slice(i + 1).find((n) => n.level <= h.level);
    const slug = uniqueSlug(headingSlug(h.title), taken);
    taken.add(slug);
    return { ...h, slug, end: next ? next.start : md.length };
  });
}

/**
 * The headings of a page, and whether it ends inside a paragraph (a list item or quote included),
 * whose text would run on into a following line that isn't an ATX heading.
 */
function scan(md: string): { headings: Omit<Section, "end" | "slug">[]; openParagraph: boolean } {
  const headings: Omit<Section, "end" | "slug">[] = [];
  let fence: { char: string; length: number } | null = null;
  let inComment = false;
  let paragraph: { start: number; lines: string[]; setext: boolean } | null = null;

  for (const line of lines(md)) {
    const text = line.text;
    if (fence) {
      const close = FENCE.exec(text);
      if (close && close[1]![0] === fence.char && close[1]!.length >= fence.length && close[2]!.trim() === "") fence = null;
      continue;
    }
    if (inComment) {
      if (text.includes("-->")) inComment = false;
      continue;
    }
    if (text.trim() === "") {
      paragraph = null;
      continue;
    }
    const open = FENCE.exec(text);
    if (open && !(open[1]![0] === "`" && open[2]!.includes("`"))) {
      fence = { char: open[1]![0]!, length: open[1]!.length };
      paragraph = null;
      continue;
    }
    if (/^ {0,3}<!--/.test(text) && !text.includes("-->")) {
      inComment = true;
      paragraph = null;
      continue;
    }
    const atx = ATX.exec(text);
    if (atx) {
      const title = (atx[2] ?? "").trim().replace(/(?:^|[ \t]+)#+[ \t]*$/, "").trim();
      headings.push({ title: plain(title), level: atx[1]!.length, start: line.start });
      paragraph = null;
      continue;
    }
    const underline = SETEXT.exec(text);
    if (paragraph?.setext && underline) {
      headings.push({ title: plain(paragraph.lines.join(" ")), level: underline[1]![0] === "=" ? 1 : 2, start: paragraph.start });
      paragraph = null;
      continue;
    }
    if (!paragraph && (INDENTED_CODE.test(text) || THEMATIC_BREAK.test(text))) continue;
    if (paragraph && THEMATIC_BREAK.test(text)) {
      paragraph = null;
      continue;
    }
    // A list item or a quote interrupts a paragraph, and a `---` after it is not a setext underline.
    if (NOT_SETEXT_PARAGRAPH.test(text)) paragraph = { start: line.start, lines: [text.trim()], setext: false };
    else if (paragraph) paragraph.lines.push(text.trim());
    else paragraph = { start: line.start, lines: [text.trim()], setext: true };
  }
  return { headings, openParagraph: paragraph !== null && fence === null && !inComment };
}

/** The outline `get_doc` shows: every heading with its slug, level and size. */
export function outline(md: string, sections: readonly Section[] = parseSections(md)): OutlineEntry[] {
  return sections.map((s) => ({ slug: s.slug, title: s.title, level: s.level, size: s.end - s.start }));
}

/** One section by its slug (any case); NOT_FOUND listing the page's slugs otherwise. */
export function findSection(md: string, slug: string, sections: readonly Section[] = parseSections(md)): Section {
  const wanted = sectionSlugOf(slug);
  const found = sections.find((s) => s.slug === wanted);
  if (found) return found;
  throw notFound(`Section "${slug}"`, sections.length ? `This page's sections are: ${listSlugs(sections)}.` : "This page has no headings, so it has no sections; read it whole with get_doc.");
}

/** A section name as given (any case, with or without a leading "#"), as slugs are compared. */
export function sectionSlugOf(given: string): string {
  return given.trim().toLowerCase().replace(/^#/, "");
}

/** A section as `get_doc` returns it. */
export function sectionDto(md: string, section: Section): SectionDTO {
  return { slug: section.slug, title: section.title, level: section.level, size: section.end - section.start, content: md.slice(section.start, section.end) };
}

/**
 * The page with one section, heading and subsections included, replaced by `replacement` (as
 * `get_doc` with `section` returned it, edited). An empty replacement removes the section. The text
 * around it is kept as it was, and so is the whitespace that ended the section.
 */
export function replaceSection(md: string, slug: string, replacement: string): string {
  const section = findSection(md, slug);
  const nl = md.includes("\r\n") ? "\r\n" : "\n";
  let before = md.slice(0, section.start);
  const after = md.slice(section.end);
  const body = replacement.replace(/\s+$/, "");
  // Text left ending in a paragraph (no blank line after it) would run on into what now follows
  // it unless that is an ATX heading: a setext title would join the paragraph. A blank line
  // keeps them apart. Where the page had a paragraph run straight into the section, the section's
  // heading is ATX (a setext title would have taken the paragraph in), so an unchanged write-back
  // adds nothing and stays a no-op (decisions.md D37).
  const joins = (text: string, next: string) => next !== "" && !startsWithAtx(next) && scan(text).openParagraph;
  if (!body) return joins(before, after) ? `${before}${nl}${after}` : before + after;
  if (joins(before, body)) before += nl;
  // Keep the whitespace the section ended with, so an unchanged section written back changes nothing.
  let tail = /\s*$/.exec(md.slice(section.start, section.end))![0];
  if (!BLANK_LINE.test(tail) && joins(body, after)) tail = `${nl}${nl}`;
  return `${before}${body}${tail}${after}`;
}

/** A line break, optional spaces, then another: the whitespace holds a blank line (CRLF too). */
const BLANK_LINE = /\n[ \t\r]*\n/;

/** Whether the text's first line is an ATX heading, which interrupts a paragraph. */
function startsWithAtx(text: string): boolean {
  const first = text.slice(0, text.indexOf("\n") < 0 ? text.length : text.indexOf("\n")).replace(/\r$/, "");
  return ATX.test(first);
}

/** The innermost section holding `offset` (a match found by search), or null before the first heading. */
export function sectionAt(sections: readonly Section[], offset: number): Section | null {
  let found: Section | null = null;
  for (const s of sections) {
    if (s.start > offset) break;
    if (offset < s.end) found = s;
  }
  return found;
}

/** A heading's slug: as doc slugs are made from titles (lowercase ASCII words joined by hyphens). */
export function headingSlug(title: string): string {
  return /[a-z0-9]/i.test(title.normalize("NFKD")) ? slugify(title) : NO_TEXT;
}

/** Heading text without link targets and image syntax: "[API](doc://arch/api) notes" reads "API notes". */
function plain(title: string): string {
  return title.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").trim();
}

function listSlugs(sections: readonly Section[]): string {
  const MAX = 60;
  const shown = sections.slice(0, MAX).map((s) => `"${s.slug}"`).join(", ");
  return sections.length > MAX ? `${shown}, and ${sections.length - MAX} more (see the outline from get_doc)` : shown;
}

/** The page's lines with where each starts; a trailing "\r" is dropped from the text, and a final line break ends the last line. */
function* lines(md: string): Generator<{ text: string; start: number }> {
  let pos = 0;
  while (pos <= md.length) {
    const nl = md.indexOf("\n", pos);
    const end = nl < 0 ? md.length : nl;
    yield { text: md.slice(pos, end).replace(/\r$/, ""), start: pos };
    if (nl < 0 || nl + 1 === md.length) return;
    pos = nl + 1;
  }
}
