import type { MarkedExtension, Token, Tokens } from "marked";
import { EMBED_ATTR, embedTarget } from "./doc-embeds";
import { LINK_SCHEMES, linkHref } from "./links";

const escapeAttr = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

// `.`, `+` and `-` as one-character classes: `\-` is a syntax error under START's `u` flag.
const schemes = LINK_SCHEMES.map((s) => s.replace(/[.+-]/g, "[$&]")).join("|");
// A bare link in text, e.g. task://TASKER-12, space://WEB or doc://arch/overview. The target may
// contain `/` and ends before trailing punctuation, so "see task://WEB-1." links WEB-1. A link doesn't
// start inside a word ("subtask://", "foo_task://"): START skips those when marked looks for where
// the next link may begin, and the tokenizer checks the text before it, which START doesn't always see.
const WORD_CHAR = /[\p{L}\p{N}_]/u;
const BARE = new RegExp(`^(?:${schemes})://[A-Za-z0-9_](?:[A-Za-z0-9_./-]*[A-Za-z0-9_/])?(?:#[A-Za-z0-9_.=-]*[A-Za-z0-9_])?`, "i");
const START = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${schemes})://`, "iu");
// A list or folder link by name (list://WEB/Beta launch) may hold spaces, which a bare link can't
// (SCAFF-15): when a word follows after a space, the name may go on, so the bare link is left as text
// rather than opening the wrong list. A markdown link takes the whole name: [Beta launch](<list://WEB/Beta launch>).
const NAMED_SPACE_OBJECT = /^(?:list|folder):\/\/(?!(?:lst|fol)_[0-9a-z]+(?:$|#))/i;
const NAME_GOES_ON = /^[ \t]+[\p{L}\p{N}]/u;
const mayBeCut = (uri: string, rest: string) => NAMED_SPACE_OBJECT.test(uri) && NAME_GOES_ON.test(rest);

/**
 * An anchor the app opens itself (see `Markdown`'s click handler); `data-link` keeps the URI.
 * The tooltip is the author's link title when there is one, else the URI.
 */
function anchor(uri: string, href: string, inner: string, title?: string | null): string {
  return `<a href="${escapeAttr(href)}" data-link="${escapeAttr(uri)}" title="${escapeAttr(title || uri)}">${inner}</a>`;
}

/** The asset id of an `asset://` link, or null. */
export const assetIdOfLink = (href: string) => /^asset:\/\/(ast_[0-9a-z]+)$/.exec(href.trim())?.[1] ?? null;

/**
 * Turns links to the app's objects into links that open in the app: bare URIs in text
 * (`task://WEB-12`), autolinks (`<task://WEB-12>`) and markdown links (`[the API task](task://WEB-12)`).
 * Schemes come from the table in `links.ts`; unknown ones, and URIs in code, stay as written.
 * Embedded assets (`![alt](asset://ast_...)`) become `<img data-asset>` placeholders without a
 * source: their content needs a signed URL from the server, which `useAssetEmbeds` fills in.
 * Embedded docs (`![caption](doc://...)`) become a `<span data-embed>` holding a link to the doc,
 * where `useDocEmbeds` draws a diagram; one inside a link (`[![caption](doc://...)](https://...)`) is
 * shown as its caption only, since a canvas inside an `<a>` would follow the link on every click.
 */
export const markdownLinks: MarkedExtension = {
  walkTokens(token: Token) {
    if (token.type !== "link") return;
    const mark = (tokens: Token[] | undefined) => {
      for (const t of tokens ?? []) {
        if (t.type === "image") (t as Tokens.Image & { inLink?: boolean }).inLink = true;
        mark((t as { tokens?: Token[] }).tokens);
      }
    };
    mark(token.tokens);
  },
  extensions: LINK_SCHEMES.length
    ? [
        {
          name: "appLink",
          level: "inline",
          start: (src) => src.match(START)?.index,
          tokenizer(src, tokens) {
            if (this.lexer.state.inLink) return undefined;
            // marked hands START the source from its second character, so the character before the
            // match may be the end of the text already lexed: "xtask://WEB-1" stays text.
            const before = tokens.at(-1)?.raw.slice(-1);
            if (before && WORD_CHAR.test(before)) return undefined;
            const m = BARE.exec(src);
            if (!m || !linkHref(m[0]) || mayBeCut(m[0], src.slice(m[0].length))) return undefined;
            return { type: "appLink", raw: m[0], uri: m[0] };
          },
          renderer: (token) => anchor(token.uri as string, linkHref(token.uri as string) ?? "#", escapeAttr(token.uri as string)),
        },
      ]
    : [],
  renderer: {
    image(token: Tokens.Image) {
      // The doc editor's stand-in for a file still uploading (components/docs/editor/markdown-insert.ts).
      if (token.href.startsWith("uploading:")) return `<span class="asset-missing uploading">${escapeAttr(token.text)}</span>`;
      // An embedded doc (a diagram, drawn by useDocEmbeds): a link to it until then, or for good on another kind.
      if (embedTarget(token.href) && linkHref(token.href)) {
        if ((token as Tokens.Image & { inLink?: boolean }).inLink) return escapeAttr(token.text || token.href);
        const link = anchor(token.href, linkHref(token.href)!, escapeAttr(token.text || token.href), token.title);
        return `<span class="doc-embed" ${EMBED_ATTR}="${escapeAttr(token.href.trim())}" data-caption="${escapeAttr(token.text)}">${link}</span>`;
      }
      const id = assetIdOfLink(token.href);
      if (!id) return false;
      const title = token.title ? ` title="${escapeAttr(token.title)}"` : "";
      return `<img data-asset="${id}" alt="${escapeAttr(token.text)}"${title}>`;
    },
    link(token: Tokens.Link) {
      const href = linkHref(token.href);
      return href ? anchor(token.href, href, this.parser.parseInline(token.tokens), token.title) : false;
    },
  },
};
