import { marked, type Tokens } from "marked";
import type { DocPage } from "./api/types";
import { embedTarget } from "./doc-embeds";

/**
 * A page's own diagrams in the web app (docs.md §10.4 and §10.5, DOCS-20): their blocks' ids, the
 * `block=` section a deep link into one opens the page at, and which of them the text still embeds.
 */

/** A diagram the page owns, as `get_doc` lists it under `diagrams`. */
export interface OwnedDiagram {
  uri: string;
  stable_uri: string;
  title: string;
  /** Whether the saved page embeds it. */
  used: boolean;
}

/** The page's own diagrams (`get_doc`'s `diagrams`), or none. */
export function ownedDiagrams(page: DocPage): OwnedDiagram[] {
  return Array.isArray(page.diagrams) ? (page.diagrams as OwnedDiagram[]) : [];
}

/** An embed's block on the page: its id, and whether it is the first embed of its target (not a repeat). */
export interface EmbedBlock {
  id: string;
  first: boolean;
}

/**
 * Each embed's block, in page order (docs.md §10.1): the link's target as written (`doc_...` or
 * the slug), with `-2`, `-3`, ... on repeats of the same target. (The server also skips a number
 * another block already has; that rare case isn't repeated here.)
 */
export function embedBlocks(uris: readonly string[]): EmbedBlock[] {
  const seen = new Map<string, number>();
  return uris.map((uri) => {
    const base = embedTarget(uri)?.doc ?? uri;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { id: n === 1 ? base : `${base}-${n}`, first: n === 1 };
  });
}

/** Each embed's block id, in page order (`embedBlocks`). */
export const embedBlockIds = (uris: readonly string[]): string[] => embedBlocks(uris).map((b) => b.id);

/**
 * Whether a deep link's block names an embed: by its block id, or, for the first embed of the doc
 * (a repeat is told apart by its place, not by a `-N` its slug may end in), by the doc's id or slug.
 */
export const blockNames = (block: string, embed: EmbedBlock, doc: { id: string; slug: string }) =>
  embed.id === block || (embed.first && (block === doc.id || block === doc.slug));

const BLOCK = "block=";

/** The page section naming a block, with a `node=`/`edge=` fragment inside it to select: `block=doc_x:node=api`. */
export const blockSection = (block: string, fragment?: string | null) => `${BLOCK}${block}${fragment ? `:${fragment}` : ""}`;

/** The block and the fragment inside it a `block=` section names, or null for a heading's section. */
export function parseBlockSection(section: string | undefined): { block: string; fragment: string | null } | null {
  if (!section?.startsWith(BLOCK)) return null;
  const rest = section.slice(BLOCK.length);
  const colon = rest.indexOf(":");
  return colon < 0 ? { block: rest, fragment: null } : { block: rest.slice(0, colon), fragment: rest.slice(colon + 1) || null };
}

/**
 * Where an owned diagram's own link opens: its page, at the diagram's block, carrying a `#node=` or
 * `#edge=` along (null for a standalone diagram).
 */
export function ownerRoute(doc: DocPage, section: string | undefined): { collection: string; doc: string; section: string } | null {
  const owner = doc.owner ? embedTarget(doc.owner) : null;
  if (!owner?.collection) return null;
  return { collection: owner.collection, doc: owner.doc, section: blockSection(doc.id, section && /^(node|edge)=/.test(section) ? section : null) };
}

/**
 * Every `doc://` link the markdown embeds (`![...](doc://...)`), as `marked` reads it: not the
 * syntax shown in a code block or code span, which the server doesn't count either.
 */
export function embeddedDocLinks(content: string): string[] {
  const links: string[] = [];
  marked.walkTokens(marked.lexer(content), (t) => {
    if (t.type === "image" && /^doc:\/\//.test((t as Tokens.Image).href)) links.push((t as Tokens.Image).href);
  });
  return links;
}

/** The doc id in a stable link (`doc://arch/doc_...`). */
export const docIdOf = (stableUri: string) => /doc_[0-9a-z]+/i.exec(stableUri)?.[0] ?? stableUri;

/** Whether the text embeds the diagram, by its stable link or its readable one. */
export function isEmbedded(diagram: OwnedDiagram, content: string): boolean {
  const id = docIdOf(diagram.stable_uri);
  const readable = embedTarget(diagram.uri);
  return embeddedDocLinks(content).some((href) => {
    const t = embedTarget(href);
    return !!t && (t.doc === id || (!!readable && t.collection === readable.collection && t.doc === readable.doc));
  });
}

/** The markdown embedding a diagram, as the server writes it: `![Title](doc://arch/doc_...)`. */
export const embedMarkdown = (title: string, stableUri: string) => `![${title.replace(/[\\[\]]/g, "\\$&")}](${stableUri})`;
