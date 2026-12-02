import type { MarkedExtension, Tokens } from "marked";
import { LINK_SCHEMES, linkHref } from "./links";

const escapeAttr = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const schemes = LINK_SCHEMES.map((s) => s.replace(/[.+-]/g, "\\$&")).join("|");
// A bare link in text, e.g. task://TASKER-12 or space://WEB. It ends before trailing punctuation,
// so "see task://WEB-1." links WEB-1, and doesn't start inside a word ("subtask://" isn't one).
const BARE = new RegExp(`^(?:${schemes})://[A-Za-z0-9_](?:[A-Za-z0-9_.-]*[A-Za-z0-9_])?(?:#[A-Za-z0-9_.=-]+)?`, "i");
const START = new RegExp(`(?<![A-Za-z0-9_])(?:${schemes})://`, "i");

/**
 * An anchor the app opens itself (see `Markdown`'s click handler); `data-link` keeps the URI.
 * The tooltip is the author's link title when there is one, else the URI.
 */
function anchor(uri: string, href: string, inner: string, title?: string | null): string {
  return `<a href="${escapeAttr(href)}" data-link="${escapeAttr(uri)}" title="${escapeAttr(title || uri)}">${inner}</a>`;
}

/**
 * Turns links to the app's objects into links that open in the app: bare URIs in text
 * (`task://WEB-12`), autolinks (`<task://WEB-12>`) and markdown links (`[the API task](task://WEB-12)`).
 * Schemes come from the table in `links.ts`; unknown ones, and URIs in code, stay as written.
 */
export const markdownLinks: MarkedExtension = {
  extensions: LINK_SCHEMES.length
    ? [
        {
          name: "appLink",
          level: "inline",
          start: (src) => src.match(START)?.index,
          tokenizer(src) {
            if (this.lexer.state.inLink) return undefined;
            const m = BARE.exec(src);
            if (!m || !linkHref(m[0])) return undefined;
            return { type: "appLink", raw: m[0], uri: m[0] };
          },
          renderer: (token) => anchor(token.uri as string, linkHref(token.uri as string) ?? "#", escapeAttr(token.uri as string)),
        },
      ]
    : [],
  renderer: {
    link(token: Tokens.Link) {
      const href = linkHref(token.href);
      return href ? anchor(token.href, href, this.parser.parseInline(token.tokens), token.title) : false;
    },
  },
};
