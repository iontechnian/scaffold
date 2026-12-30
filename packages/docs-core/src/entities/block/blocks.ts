import { Lexer, type Token } from "marked";
import { children } from "../markdown/embeds.js";
import { blockError, type BlockKind, type BlockKindRegistry, type BlockSource, type ParsedBlock } from "./block-kind.js";

/** A fenced code block's opening fence (marked keeps it in the token's `raw`); indented code has none. */
const FENCED = /^ {0,3}(?:`{3,}|~{3,})/;

/**
 * The blocks a markdown page holds, in page order, each parsed by its kind (docs/suite/docs.md
 * §10.2). The text is read with marked's lexer, the parser the web app renders with and
 * `embeddedDocLinks` reads embeds with, so a fence inside a list or a blockquote is a block too,
 * while indented code, code spans and a fence wrapped in a longer fence never are. Only fences whose
 * info string's first word a registered kind matches are blocks (```` ```ts ```` stays code).
 *
 * An embed (`![caption](doc://...)`, not inside a link) is a block of the kind matching its target's
 * doc kind (`match: { embedOf }`), which `targetKind` says by link as written (`embedTargets` looks
 * them up). Without `targetKind` (a read of the text alone, such as `fragments`), every doc embed
 * goes to the first embed kind. An embed's id is its kind's (the diagram kind: the link's target);
 * the same id again on the page gets `-2`, `-3`, ... in page order (docs.md §10.1).
 */
export function findBlocks(md: string, registry: BlockKindRegistry, targetKind?: (href: string) => string | undefined): ParsedBlock[] {
  if (registry.empty || !md) return [];
  // marked reads "\r\n" as "\n", so offsets in its text are mapped back to the page's.
  const text = md.replace(/\r\n?/g, "\n");
  const toPage = offsetMap(md, text);
  const lineStarts = [0];
  for (let i = md.indexOf("\n"); i >= 0; i = md.indexOf("\n", i + 1)) lineStarts.push(i + 1);
  const lineOf = (offset: number) => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid]! <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };

  const found: ParsedBlock[] = [];
  let start = 0;
  for (const top of Lexer.lex(text, { gfm: true })) {
    const end = start + top.raw.length;
    let cursor = start;
    // A nested token's raw has its container's markers (`> `, list indent) removed, so it is found
    // in its container's text by its first line, searching on from the last code found there. Every
    // nested code block and code span moves the search on, so a later block is never placed on an
    // example of its fence inside earlier code.
    const locate = (raw: string): number | null => {
      const lines = raw.replace(/\n+$/, "").split("\n");
      const first = lines[0]!.trim();
      const pos = first ? text.indexOf(first, cursor) : -1;
      if (pos < 0 || pos >= end) return null;
      cursor = pos + first.length;
      const last = lines.length > 1 ? lines[lines.length - 1]!.trim() : "";
      const close = last ? text.indexOf(last, cursor) : -1;
      if (close >= 0 && close < end) cursor = close + last.length;
      return pos;
    };
    const visit = (token: Token, nested: boolean) => {
      if (token.type === "link") {
        // An image inside a link is shown as the link's text, not embedded (as `embeddedDocLinks`).
        if (nested) locate(token.raw);
        return;
      }
      if (token.type === "image") {
        const image = token as Token & { href: string };
        const at = locate(image.raw);
        const href = image.href.trim();
        if (at === null || !registry.matchesEmbeds || !href.startsWith("doc://") || href.endsWith("/")) return;
        const kind = targetKind ? registry.byEmbedOf(targetKind(href) ?? "") : registry.anyEmbedKind();
        if (!kind) return;
        const offset = toPage(at);
        const source: BlockSource = { kind: kind.name, raw: image.raw, body: "", info: "", target: href, offset, line: lineOf(offset) };
        found.push(parse(kind, source));
        return;
      }
      if (token.type === "codespan") {
        if (nested) locate(token.raw);
        return;
      }
      if (token.type === "code") {
        const code = token as Token & { lang?: string; text: string };
        const at = nested ? (locate(code.raw) ?? start) : start;
        if (!FENCED.test(code.raw)) return;
        const info = (code.lang ?? "").trim();
        const word = info.split(/\s+/, 1)[0]!.toLowerCase();
        const kind = word ? registry.byFence(word) : undefined;
        if (!kind) return;
        const offset = toPage(at);
        const source: BlockSource = { kind: kind.name, raw: code.raw.replace(/\n+$/, ""), body: code.text, info: info.slice(word.length).trim(), offset, line: lineOf(offset) };
        found.push(parse(kind, source));
        return;
      }
      for (const child of children(token)) visit(child, true);
    };
    visit(top, false);
    start = end;
  }
  // A repeated embed's id is numbered: the second gets `-2`, the third `-3`, so only repeats move.
  // A number whose id another block already has (a slug that itself ends in `-2`) is skipped, so
  // numbering never makes two blocks share an id.
  const used = new Set(found.flatMap((b) => (b.id === null ? [] : [b.id])));
  const seen = new Map<string, number>();
  return found.map((b) => {
    if (b.target === undefined || b.id === null) return b;
    if (!seen.has(b.id)) {
      seen.set(b.id, 1);
      return b;
    }
    let n = seen.get(b.id)!;
    let id: string;
    do id = `${b.id}-${++n}`;
    while (used.has(id));
    seen.set(b.id, n);
    used.add(id);
    return { ...b, id };
  });
}

/** A block as its kind parses it; `parse` shouldn't throw, and if it does the block still shows, with the error. */
function parse(kind: BlockKind, source: BlockSource): ParsedBlock {
  let parsed: ParsedBlock;
  try {
    parsed = kind.parse(source);
  } catch (error) {
    parsed = { ...source, id: null, error: blockError(error) };
  }
  return { ...parsed, ...source };
}

/** Maps an offset in `text` (the page with "\r\n" and "\r" read as "\n") to the same place in `md`. */
function offsetMap(md: string, text: string): (offset: number) => number {
  if (md.length === text.length) return (offset) => offset;
  const removed: number[] = []; // offsets in `text` after which a "\r" was dropped
  let dropped = 0;
  for (let i = 0; i < md.length; i++) {
    if (md[i] === "\r" && md[i + 1] === "\n") removed.push(i - dropped++);
  }
  return (offset) => {
    let lo = 0;
    let hi = removed.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (removed[mid]! <= offset) lo = mid + 1;
      else hi = mid;
    }
    return offset + lo;
  };
}
