import { invalid, notFound } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import type { CollectionRepository } from "../collection/collection.repository.js";
import type { CollectionsTable } from "../collection/collection.table.js";
import { parseDocLink } from "./doc-link.js";
import { DOC_ID } from "./doc-uri.js";
import type { DocsTable } from "./doc.table.js";

/** A doc row with its collection, which every read and write needs for links. */
export interface DocWithCollection {
  doc: DocsTable;
  collection: CollectionsTable;
}

/** Doc lookups other services reuse. Stateless; every method takes the executor. */
export class DocRepository {
  constructor(private readonly collections: CollectionRepository) {}

  /**
   * A doc by link (`doc://arch/overview`, `doc://arch/doc_...`, `doc://doc_...`), `arch/overview`,
   * id, or, when `within` is given, a bare slug in that collection. A `#fragment` is refused: it
   * names part of a doc, and these callers want the doc.
   */
  async resolve(db: Db, ref: string, within?: CollectionsTable): Promise<DocWithCollection> {
    const r = ref.trim();
    if (DOC_ID.test(r)) return this.byId(db, r, r);
    if (!r.includes("://") && !r.includes("/")) {
      if (!within) throw invalid(`"${r}" doesn't say which collection the doc is in.`, 'Pass the doc\'s link ("doc://arch/overview"), "arch/overview", or its id ("doc_...").');
      return this.bySlug(db, within, r.toLowerCase(), r);
    }
    const { target } = parseDocLink(r.includes("://") ? r : `doc://${r}`);
    if (target.type === "collection") throw invalid(`"${r}" is a collection, not a doc.`, `Pass a doc in it: "doc://${target.key}/<slug>"; list_docs with collection "${target.key}" lists them.`);
    if (target.fragment !== null) throw invalid(`"${r}" points at part of a doc.`, `Drop the "#${target.fragment}" part to name the whole doc; to edit that section, pass section: "${target.fragment}" with \`section_content\`.`);
    if (target.type === "id") return this.byId(db, target.id, r);
    const collection = await this.collections.resolve(db, target.key);
    if (target.type === "path") return this.bySlug(db, collection, target.slug, r);
    const found = await this.byId(db, target.id, r);
    if (found.collection.id !== collection.id) throw this.missing(r, collection);
    return found;
  }

  private async byId(db: Db, id: string, shown: string): Promise<DocWithCollection> {
    const doc = await db.selectFrom("docs").selectAll().where("id", "=", id).executeTakeFirst();
    if (!doc) throw this.missing(shown);
    const collection = await db.selectFrom("collections").selectAll().where("id", "=", doc.collection_id).executeTakeFirstOrThrow();
    return { doc, collection };
  }

  private async bySlug(db: Db, collection: CollectionsTable, slug: string, shown: string): Promise<DocWithCollection> {
    const doc = await db.selectFrom("docs").selectAll().where("collection_id", "=", collection.id).where("slug", "=", slug).executeTakeFirst();
    if (!doc) throw this.missing(shown, collection);
    return { doc, collection };
  }

  private missing(shown: string, collection?: CollectionsTable) {
    return notFound(
      `Doc "${shown}"`,
      collection ? `list_docs with collection "${collection.key}" lists its docs and their slugs.` : "list_docs lists the collections; list_docs with a collection lists its docs.",
    );
  }

  /** The slugs in a collection that are `base` or `base-...` (archived docs included), for `uniqueSlug`. */
  async slugsLike(db: Db, collectionId: string, base: string): Promise<Set<string>> {
    // A slug has only letters, digits and hyphens, so it holds no `like` wildcard to escape.
    const rows = await db
      .selectFrom("docs")
      .select("slug")
      .where("collection_id", "=", collectionId)
      .where((eb) => eb.or([eb("slug", "=", base), eb("slug", "like", `${base}-%`)]))
      .execute();
    return new Set(rows.map((r) => r.slug));
  }

  /**
   * Locks every doc row of a collection (`for update`) until the transaction ends, so the tree read
   * after it is current: a create or move under one of them (whose foreign-key check takes a key-share
   * lock on the parent row) waits, and one already in flight finishes first.
   */
  async lockTree(db: Db, collectionId: string): Promise<void> {
    await db.selectFrom("docs").select("id").where("collection_id", "=", collectionId).forUpdate().execute();
  }

  /** The collection's docs, ordered for a tree (by parent, position, then creation). */
  tree(db: Db, collectionId: string) {
    return db.selectFrom("docs").selectAll().where("collection_id", "=", collectionId).orderBy("position").orderBy("id").execute();
  }
}
