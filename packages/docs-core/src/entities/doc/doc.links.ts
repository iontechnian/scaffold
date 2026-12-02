import { chunk, type LinkResolver, type LinkTarget, type ParsedLink } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { collectionUri } from "../collection/collection-key.js";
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
 * - A `#fragment` on a doc (a heading slug, a diagram's `node=id`) is kept on both forms; whether
 *   the section exists isn't checked yet (DOCS-5).
 *
 * A collection key without its "/" (`doc://arch`) is refused, which also keeps `get_activity`'s
 * prefix filter `doc://arch/` matching as written. Describes a batch in two queries at most.
 */
export class DocLinkResolver implements LinkResolver {
  readonly schemes = ["doc"] as const;

  parse(uri: string): ParsedLink {
    return parseDocLink(uri).link;
  }

  async describe(db: Db, links: readonly ParsedLink[]): Promise<Map<string, LinkTarget>> {
    const out = new Map<string, LinkTarget>();
    const targets = links.map((l) => ({ uri: l.uri, target: parseDocLink(l.uri).target }));
    const withFragment = (uri: string, t: DocTarget) => (t.type !== "collection" && t.fragment !== null ? `${uri}#${t.fragment}` : uri);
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
              .select(["docs.id", "docs.slug", "docs.title", "collections.key"])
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
      for (const { uri, target: t } of part) {
        if (t.type === "collection") {
          const col = colByKey.get(t.key);
          if (col) out.set(uri, { kind: "collection", title: col.name, stable: collectionUri(col.key), readable: collectionUri(col.key) });
          continue;
        }
        const doc = t.type === "path" ? docByPath.get(`${t.key}/${t.slug}`) : docById.get(t.id);
        if (!doc || (t.type === "path-id" && doc.key !== t.key)) continue;
        out.set(uri, { kind: "doc", title: doc.title, stable: withFragment(docStableUri(doc.key, doc.id), t), readable: withFragment(docUri(doc.key, doc.slug), t) });
      }
    }
    return out;
  }
}
