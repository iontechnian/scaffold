import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const m0006_collection_folders: Migration = {
  async up(db: Kysely<any>) {
    // SCAFF-5 (decisions.md D59): a collection may sit in a Tasker folder of its own space. `folder`
    // holds the folder's stable link (`folder://fol_...`) or null: text, no foreign key, because
    // Docs doesn't own folders (like `space`, D33). A space's collections are listed by `space`, so
    // no index is needed for the folder.
    await db.schema.alterTable("collections").addColumn("folder", "text").execute();
  },
};
