import { Lexer, type Token } from "marked";
import { children } from "../markdown/embeds.js";
import { blockError, type BlockKindRegistry, type BlockSource, type ParsedBlock } from "./block-kind.js";

/** A fenced code block's opening fence (marked keeps it in the token's `raw`); indented code has none. */
const FENCED = /^ {0,3}(?:`{3,}|~{3,})/;

/**
 * The blocks a markdown page holds, in page order, each parsed by its kind (docs/suite/docs.md
 * §10.2). The text is read with marked's lexer, the parser the web app renders with and
 * `embeddedDocLinks` reads embeds with, so a fence inside a list or a blockquote is a block too,
 * while indented code, code spans and a fence wrapped in a longer fence never are. Only fences whose
 * info string's first word a registered kind matches are blocks (```` ```ts ```` stays code).
 */
export function findBlocks(md: string, registry: BlockKindRegistry): ParsedBlock[] {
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
    const visit = (token: Token, nested: boolean) => {
      if (token.type === "code") {
        const code = token as Token & { lang?: string; text: string };
        if (!FENCED.test(code.raw)) return;
        const info = (code.lang ?? "").trim();
        const word = info.split(/\s+/, 1)[0]!.toLowerCase();
        const kind = word ? registry.byFence(word) : undefined;
        if (!kind) return;
        // A nested block's raw has its container's markers (`> `, list indent) removed, so it is
        // found in its container by its opening fence line.
        let at = start;
        if (nested) {
          const first = code.raw.split("\n", 1)[0]!.trim();
          const pos = text.indexOf(first, cursor);
          if (pos >= 0 && pos < end) {
            at = pos;
            cursor = pos + first.length;
          }
        }
        const offset = toPage(at);
        const source: BlockSource = { kind: kind.name, raw: code.raw.replace(/\n+$/, ""), body: code.text, info: info.slice(word.length).trim(), offset, line: lineOf(offset) };
        let parsed: ParsedBlock;
        try {
          parsed = kind.parse(source);
        } catch (error) {
          // `parse` shouldn't throw; if it does, the block still shows, with the error.
          parsed = { ...source, id: null, error: blockError(error) };
        }
        found.push({ ...parsed, ...source });
        return;
      }
      for (const child of children(token)) visit(child, true);
    };
    visit(top, false);
    start = end;
  }
  return found;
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
