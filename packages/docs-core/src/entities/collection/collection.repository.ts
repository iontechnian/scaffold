import { notFound } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import type { CollectionsTable } from "./collection.table.js";

const ID = /^col_[0-9a-z]+$/;

/** Collection lookups other services reuse. Stateless; every method takes the executor. */
export class CollectionRepository {
  /** By key (any case) or id; NOT_FOUND names the existing keys. */
  async resolve(db: Db, ref: string): Promise<CollectionsTable> {
    const r = ref.trim();
    const row = ID.test(r)
      ? await db.selectFrom("collections").selectAll().where("id", "=", r).executeTakeFirst()
      : await db.selectFrom("collections").selectAll().where("key", "=", r.toLowerCase()).executeTakeFirst();
    if (row) return row;
    const keys = (await db.selectFrom("collections").select("key").where("archived_at", "is", null).orderBy("key").execute()).map((c) => c.key);
    throw notFound(`Collection "${r}"`, keys.length ? `Collections: ${keys.join(", ")}. Pass a key or a collection id.` : "There are no collections yet; create one with create_collection.");
  }

  /**
   * Locks the collection's row until the transaction ends: `update` for a doc delete, `share` for a
   * create or move under a parent, taken before the parent is read (decisions.md D99 (4)). So the
   * delete's tree read is current, a create or move never points at a parent the delete removed (it
   * runs first and goes with the subtree, or reads the parent afterwards and gets NOT_FOUND), and
   * every path locks the collection before any doc row, so they can't deadlock on each other.
   */
  async lock(db: Db, id: string, mode: "share" | "update"): Promise<void> {
    const q = db.selectFrom("collections").select("id").where("id", "=", id);
    await (mode === "update" ? q.forUpdate() : q.forShare()).execute();
  }

  byKey(db: Db, key: string) {
    return db.selectFrom("collections").selectAll().where("key", "=", key).executeTakeFirst();
  }
}
