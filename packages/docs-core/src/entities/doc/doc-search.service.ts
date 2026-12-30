import { invalid } from "@scaffold/platform-core";
import { sql } from "kysely";
import type { Db } from "../../shared/db.js";
import type { BlockKindRegistry } from "../block/block-kind.js";
import { findBlocks } from "../block/blocks.js";
import { embedNames } from "../block/embed-targets.js";
import type { CollectionRepository } from "../collection/collection.repository.js";
import { containsLower, firstMatch, searchTerms, snippet } from "../markdown/search.js";
import { parseSections, sectionAt } from "../markdown/sections.js";
import { docStableUri, docUri } from "./doc-uri.js";
import type { DocSearchHit, DocSearchResult } from "./doc-search.dto.js";
import type { SearchDocsInput } from "./doc-search.shapes.js";

const DEFAULT_LIMIT = 10;
/** Matching docs read (without content) before archived subtrees are dropped and `limit` applied. */
const SCANNED = 1000;

/**
 * `search_docs` (docs/suite/docs.md §5, decisions.md D11): case-insensitive search over titles and
 * markdown content with `lower(...) like`, without a full-text extension. Every word must be in the title or the content. Titles that hold every word
 * rank first, then the most recently updated. Each result names the section the match is in and a
 * short snippet, so an agent can read just that section next.
 *
 * A page's owned diagrams (docs.md §10.3, §10.4) are searched as part of it: their title and text
 * (their block kind's `searchText`: labels and descriptions) with the page's title, prefiltered in
 * SQL on the stored JSON and confirmed in code, so layout keys never match. A hit names the page,
 * the section holding the diagram's block and the block's id. Owned docs never match on their own.
 */
export class DocSearchService {
  constructor(
    private readonly db: Db,
    private readonly collections: CollectionRepository,
    private readonly blocks: BlockKindRegistry,
  ) {}

  async searchDocs(input: SearchDocsInput): Promise<DocSearchResult> {
    const terms = searchTerms(input.query);
    if (!terms.length) throw invalid("The search has no words.", 'Pass one or more words as `query`, e.g. "deploy".');
    const limit = input.limit ?? DEFAULT_LIMIT;
    const col = input.collection === undefined ? null : await this.collections.resolve(this.db, input.collection);

    let q = this.db
      .selectFrom("docs")
      .innerJoin("collections", "collections.id", "docs.collection_id")
      .select([
        "docs.id",
        "docs.collection_id",
        "docs.parent_id",
        "docs.slug",
        "docs.kind",
        "docs.title",
        "docs.version",
        "docs.updated_at",
        "docs.archived_at",
        "collections.key",
        "collections.archived_at as collection_archived_at",
      ]);
    for (const term of terms) {
      q = q.where((eb) => eb.or([containsLower("docs.title", term), eb.and([eb("docs.kind", "=", "markdown"), containsLower("docs.content", term)])]));
    }
    q = q.where("docs.owner_id", "is", null);
    if (col) q = q.where("docs.collection_id", "=", col.id);
    if (!input.include_archived) {
      q = q.where("docs.archived_at", "is", null);
      if (!col) q = q.where("collections.archived_at", "is", null);
    }
    const inTitle = sql.join(terms.map((t) => containsLower("docs.title", t)), sql` and `);
    const rows = await q
      .orderBy(sql`case when ${inTitle} then 0 else 1 end`)
      .orderBy("docs.updated_at", "desc")
      .orderBy("docs.id")
      .limit(SCANNED + 1)
      .execute();

    const { matches: owned, truncated: ownedTruncated } = await this.ownedMatches(terms, col?.id ?? null, !!input.include_archived);
    const matched = new Set(rows.map((r) => r.id));
    const viaDiagram = new Map<string, OwnedMatch>();
    for (const m of owned) if (!matched.has(m.id) && !viaDiagram.has(m.id)) viaDiagram.set(m.id, m);
    const candidates = [...rows, ...viaDiagram.values()]
      .map((r, i) => ({ r, i, inTitle: terms.every((t) => r.title.toLowerCase().includes(t)) }))
      // The query's order (title matches first, then the most recently updated), which pages found
      // through a diagram join; a tie keeps the page's own matches first.
      .sort((a, b) => Number(b.inTitle) - Number(a.inTitle) || b.r.updated_at.localeCompare(a.r.updated_at) || a.i - b.i)
      .map((c) => c.r);

    // A doc under an archived parent is hidden with its subtree, as in list_docs.
    const hiddenBy = await this.archivedAncestors([...new Set(candidates.filter((r) => r.parent_id !== null).map((r) => r.collection_id))]);
    const visible = candidates
      // A collection named in `collection` is searched even when archived, as list_docs lists its tree.
      .map((r) => ({ ...r, archived: r.archived_at !== null || (!col && r.collection_archived_at !== null) || (r.parent_id !== null && hiddenBy(r.parent_id)) }))
      .filter((r) => input.include_archived || !r.archived);
    const page = visible.slice(0, limit);
    const more = visible.length > limit || rows.length > SCANNED || ownedTruncated;

    const markdown = page.filter((r) => r.kind === "markdown").map((r) => r.id);
    const contents = markdown.length ? await this.db.selectFrom("docs").select(["id", "content"]).where("id", "in", markdown).execute() : [];
    const contentOf = new Map(contents.map((c) => [c.id, c.content ?? ""]));

    const results = page.map((r): DocSearchHit => {
      const uri = docUri(r.key, r.slug);
      const titleMatch = terms.every((t) => r.title.toLowerCase().includes(t));
      let section: DocSearchHit["section"] = null;
      let excerpt: string | null = null;
      const content = contentOf.get(r.id);
      const diagram = viaDiagram.get(r.id);
      let block: string | null | undefined;
      if (diagram && content !== undefined) {
        // Found through its owned diagram: the section holding the diagram's block, a snippet of its text.
        const b = findBlocks(content, this.blocks).find((b) => b.target !== undefined && embedNames(b.target, { id: diagram.diagram_id, slug: diagram.diagram_slug }, r.key));
        const s = b ? sectionAt(parseSections(content), b.offset) : null;
        if (s) section = { slug: s.slug, title: s.title, uri: `${uri}#${s.slug}` };
        block = b?.id ?? null;
        excerpt = snippet(diagram.text, firstMatch(diagram.text, terms));
      } else if (content !== undefined) {
        const match = firstMatch(content, terms);
        const s = match ? sectionAt(parseSections(content), match.index) : null;
        if (s) section = { slug: s.slug, title: s.title, uri: `${uri}#${s.slug}` };
        excerpt = snippet(content, match);
      }
      return {
        id: r.id,
        collection: r.key,
        uri,
        stable_uri: docStableUri(r.key, r.id),
        kind: r.kind,
        title: r.title,
        title_match: titleMatch,
        section,
        snippet: excerpt,
        version: r.version,
        updated_at: r.updated_at,
        ...(block !== undefined ? { block, diagram: docUri(r.key, diagram!.diagram_slug) } : {}),
        ...(r.archived ? { archived: true } : {}),
      };
    });
    return { query: input.query, results, more };
  }

  /**
   * Pages whose owned diagrams match every word, in their text or the page's title (the SQL
   * prefilter is on the diagram's stored JSON; each is confirmed against its block kind's
   * `searchText`). One row per matching diagram, with the page's columns.
   */
  private async ownedMatches(terms: readonly string[], collectionId: string | null, includeArchived: boolean): Promise<{ matches: OwnedMatch[]; truncated: boolean }> {
    const kinds = this.blocks.all().flatMap((k) => ("embedOf" in k.match && k.searchText ? [[k.match.embedOf, k] as const] : []));
    if (!kinds.length) return { matches: [], truncated: false };
    const byKind = new Map(kinds);
    let q = this.db
      .selectFrom("docs as d")
      .innerJoin("docs as p", "p.id", "d.owner_id")
      .innerJoin("collections", "collections.id", "p.collection_id")
      .select([
        "d.id as diagram_id",
        "d.slug as diagram_slug",
        "d.kind as diagram_kind",
        "d.content as diagram_content",
        "d.title as diagram_title",
        "p.id",
        "p.collection_id",
        "p.parent_id",
        "p.slug",
        "p.kind",
        "p.title",
        "p.version",
        "p.updated_at",
        "p.archived_at",
        "collections.key",
        "collections.archived_at as collection_archived_at",
      ])
      .where("d.kind", "in", [...byKind.keys()]);
    for (const term of terms) q = q.where((eb) => eb.or([containsLower("p.title", term), containsLower("d.title", term), containsLower("d.content", term)]));
    if (collectionId !== null) q = q.where("p.collection_id", "=", collectionId);
    if (!includeArchived) {
      q = q.where("p.archived_at", "is", null);
      if (collectionId === null) q = q.where("collections.archived_at", "is", null);
    }
    const rows = await q.orderBy("p.updated_at", "desc").orderBy("d.position").orderBy("d.id").limit(SCANNED + 1).execute();
    // `truncated`: the prefilter found more rows than were read, so matches may lie past them even
    // when few of those read were confirmed (a word such as "label" is in every diagram's JSON).
    const truncated = rows.length > SCANNED;
    const matches = rows.slice(0, SCANNED).flatMap(({ diagram_content, diagram_kind, diagram_title, ...r }) => {
      const searched = byKind.get(diagram_kind)!.searchText!(diagram_content);
      if (searched === null) return [];
      const own = `${diagram_title}\n${searched}`;
      const text = `${r.title}\n${own}`;
      const lower = text.toLowerCase();
      return terms.every((t) => lower.includes(t)) ? [{ ...r, text: own }] : [];
    });
    return { matches, truncated };
  }

  /** Whether a doc or one of its ancestors is archived, for docs in these collections (one query). */
  private async archivedAncestors(collectionIds: string[]): Promise<(id: string) => boolean> {
    if (!collectionIds.length) return () => false;
    const docs = await this.db.selectFrom("docs").select(["id", "parent_id", "archived_at"]).where("collection_id", "in", collectionIds).execute();
    const byId = new Map(docs.map((d) => [d.id, d]));
    const memo = new Map<string, boolean>();
    const hidden = (id: string, depth = 0): boolean => {
      const known = memo.get(id);
      if (known !== undefined) return known;
      const doc = byId.get(id);
      // The tree has no cycles (moves are checked), but a bound keeps a damaged one from looping.
      const result = !!doc && (doc.archived_at !== null || (doc.parent_id !== null && depth < 1000 && hidden(doc.parent_id, depth + 1)));
      memo.set(id, result);
      return result;
    };
    return hidden;
  }
}

/** A page found through one of its owned diagrams: the page's columns, the diagram's id and slug, and its searched text. */
interface OwnedMatch {
  diagram_id: string;
  diagram_slug: string;
  id: string;
  collection_id: string;
  parent_id: string | null;
  slug: string;
  kind: string;
  title: string;
  version: number;
  updated_at: string;
  archived_at: string | null;
  key: string;
  collection_archived_at: string | null;
  text: string;
}
