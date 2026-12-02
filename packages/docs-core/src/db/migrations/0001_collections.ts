import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const m0001_collections: Migration = {
  async up(db: Kysely<any>) {
    // Collections (DOCS-1, docs/suite/docs.md §2). `key` is stored lowercase and never changes, so
    // a unique column is enough. `space` is an optional stable link to a Tasker space
    // (`space://spc_...`, decisions.md D33): text, no foreign key, because Docs doesn't own spaces.
    await db.schema
      .createTable("collections")
      .addColumn("id", "text", (c) => c.primaryKey())
      .addColumn("key", "text", (c) => c.notNull().unique())
      .addColumn("name", "text", (c) => c.notNull())
      .addColumn("description", "text")
      .addColumn("space", "text")
      .addColumn("created_by", "text", (c) => c.notNull())
      .addColumn("created_at", "text", (c) => c.notNull())
      .addColumn("updated_at", "text", (c) => c.notNull())
      .addColumn("archived_at", "text")
      .execute();
  },
};
