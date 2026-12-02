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

  byKey(db: Db, key: string) {
    return db.selectFrom("collections").selectAll().where("key", "=", key).executeTakeFirst();
  }
}
