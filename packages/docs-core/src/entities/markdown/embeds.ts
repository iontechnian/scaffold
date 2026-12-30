import { Lexer, type Token } from "marked";

/** Tokens a container holds: a block's or inline's `tokens`, a list's `items`, a table's cells. */
export function children(token: Token): Token[] {
  const t = token as Token & { tokens?: Token[]; items?: Token[]; header?: { tokens: Token[] }[]; rows?: { tokens: Token[] }[][] };
  return [
    ...(t.tokens ?? []),
    ...(t.items ?? []),
    ...(t.header ?? []).flatMap((c) => c.tokens),
    ...(t.rows ?? []).flat().flatMap((c) => c.tokens),
  ];
}

/**
 * The docs a markdown page embeds, as written: `![caption](doc://arch/system-overview)`, the form
 * the web app draws a diagram for (diagram.md §6), in the order they first appear, each once.
 * The text is read with the parser the web app renders it with (marked, GFM), so what it shows as
 * code (fenced or indented blocks, code spans, also inside lists and blockquotes) is skipped, and
 * so is an image inside a link, which the web shows as the link's text rather than embedding it.
 * An embed of a collection (`doc://arch/`) is left out, since only a doc can be embedded. The
 * links are not checked here: `describeEmbeds` does that.
 */
export function embeddedDocLinks(md: string): string[] {
  const found = new Set<string>();
  const walk = (tokens: Token[]) => {
    for (const token of tokens) {
      if (token.type === "link") continue;
      if (token.type === "image") {
        const href = (token as Token & { href: string }).href.trim();
        if (href.startsWith("doc://") && !href.endsWith("/")) found.add(href);
        continue;
      }
      walk(children(token));
    }
  };
  walk(Lexer.lex(md, { gfm: true }));
  return [...found];
}
