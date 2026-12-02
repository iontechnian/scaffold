import { chunk, type LinkResolver, type LinkTarget, type ParsedLink } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { collectionUri } from "../collection/collection-key.js";
import { parseSections } from "../markdown/sections.js";
import { type DocTarget, parseDocLink } from "./doc-link.js";
import { docStableUri, docUri } from "./doc-uri.js";

/**
 * `doc://` links (docs/suite/platform.md §5), registered on `docsModule.links`:
 *
 * - `doc://KEY/`: a collection. Its key never changes, so this is its stable and readable form, the
 *   one collection activity is logged under (decisions.md D33).
 * - `doc://KEY/SLUG`, `doc://KEY/doc_...` and `doc://doc_...`: a doc. Readable as
 *   `doc://KEY/SLUG`, stable as `doc://KEY/doc_...` (decisions.md D35), so a slug change doesn't
 *   break a stored link and the collection's prefix covers its docs.
 * - A `#fragment` on a doc is kept on both forms. On a markdown page it names a section and is
 *   checked against the page's outline (any case, shown lowercase): a link to a missing heading is a
 *   missing object. On other kinds (a diagram's `node=id`) it is kept unchecked.
 *
 * A collection key without its "/" (`doc://arch`) is refused, which also keeps `get_activity`'s
 * prefix filter `doc://arch/` matching as written. Describes a batch in two queries, plus one for
 * the content of markdown pages linked with a fragment.
 */
export class DocLinkResolver implements LinkResolver {
  readonly schemes = ["doc"] as const;

  parse(uri: string): ParsedLink {
    return parseDocLink(uri).link;
  }

  async describe(db: Db, links: readonly ParsedLink[]): Promise<Map<string, LinkTarget>> {
    const out = new Map<string, LinkTarget>();
    const targets = links.map((l) => ({ uri: l.uri, target: parseDocLink(l.uri).target }));
    const withFragment = (uri: string, fragment: string | null) => (fragment !== null ? `${uri}#${fragment}` : uri);
    for (const part of chunk(targets)) {
      const keys = [...new Set(part.flatMap(({ target: t }) => (t.type === "id" ? [] : [t.key])))];
      const ids = [...new Set(part.flatMap(({ target: t }) => (t.type === "id" || t.type === "path-id" ? [t.id] : [])))];
      const slugs = [...new Set(part.flatMap(({ target: t }) => (t.type === "path" ? [t.slug] : [])))];
      const collections = keys.length ? await db.selectFrom("collections").select(["id", "key", "name"]).where("key", "in", keys).execute() : [];
      const colByKey = new Map(collections.map((c) => [c.key, c]));
      const docs =
        ids.length || slugs.length
          ? await db
              .selectFrom("docs")
              .innerJoin("collections", "collections.id", "docs.collection_id")
              .select(["docs.id", "docs.slug", "docs.title", "docs.kind", "collections.key"])
              .where((eb) =>
                eb.or([
                  ...(ids.length ? [eb("docs.id", "in", ids)] : []),
                  ...(slugs.length && keys.length ? [eb.and([eb("docs.slug", "in", slugs), eb("collections.key", "in", keys)])] : []),
                ]),
              )
              .execute()
          : [];
      const docById = new Map(docs.map((d) => [d.id, d]));
      const docByPath = new Map(docs.map((d) => [`${d.key}/${d.slug}`, d]));
      const docOf = (t: Exclude<DocTarget, { type: "collection" }>) => {
        const doc = t.type === "path" ? docByPath.get(`${t.key}/${t.slug}`) : docById.get(t.id);
        return !doc || (t.type === "path-id" && doc.key !== t.key) ? undefined : doc;
      };
      const headings = await this.headings(
        db,
        part.flatMap(({ target: t }) => (t.type === "collection" || t.fragment === null ? [] : [docOf(t)])).filter((d) => d?.kind === "markdown").map((d) => d!.id),
      );
      for (const { uri, target: t } of part) {
        if (t.type === "collection") {
          const col = colByKey.get(t.key);
          if (col) out.set(uri, { kind: "collection", title: col.name, stable: collectionUri(col.key), readable: collectionUri(col.key) });
          continue;
        }
        const doc = docOf(t);
        if (!doc) continue;
        let fragment = t.fragment;
        const slugs = headings.get(doc.id);
        if (fragment !== null && slugs) {
          fragment = fragment.toLowerCase();
          if (!slugs.has(fragment)) continue;
        }
        out.set(uri, { kind: "doc", title: doc.title, stable: withFragment(docStableUri(doc.key, doc.id), fragment), readable: withFragment(docUri(doc.key, doc.slug), fragment) });
      }
    }
    return out;
  }

  /** The heading slugs of these markdown pages, for checking `#fragment`s. */
  private async headings(db: Db, ids: string[]): Promise<Map<string, Set<string>>> {
    const unique = [...new Set(ids)];
    if (!unique.length) return new Map();
    const rows = await db.selectFrom("docs").select(["id", "content"]).where("id", "in", unique).execute();
    return new Map(rows.map((r) => [r.id, new Set(parseSections(r.content ?? "").map((s) => s.slug))]));
  }
}
