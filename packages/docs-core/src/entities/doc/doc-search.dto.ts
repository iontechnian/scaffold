/** One doc `search_docs` found. */
export interface DocSearchHit {
  id: string;
  /** The collection's key. */
  collection: string;
  /** Readable link, e.g. `doc://arch/system-overview`. */
  uri: string;
  /** Stable link, e.g. `doc://arch/doc_...`: what to store. */
  stable_uri: string;
  kind: string;
  title: string;
  /** true when every word of the search is in the title. */
  title_match: boolean;
  /** The section holding the match in a markdown page, with a link `get_doc` reads it by; null before the first heading or with no match in the content. */
  section: { slug: string; title: string; uri: string } | null;
  /** A short excerpt around the match, or the start of the page when only the title matched. */
  snippet: string | null;
  version: number;
  updated_at: string;
  /**
   * When the page matched only through a diagram it owns (docs.md §10.3): the diagram's block id on
   * the page (null when the page no longer embeds it); `section` is the section holding the block.
   */
  block?: string | null;
  /** With `block`: the owned diagram that matched, as its readable link (read it with get_diagram). */
  diagram?: string;
  /** Present (true) for an archived doc, one under an archived parent, or one in an archived collection. */
  archived?: boolean;
}

/** `search_docs`'s answer. */
export interface DocSearchResult {
  query: string;
  results: DocSearchHit[];
  /** true when more docs matched than `limit`. */
  more: boolean;
}
