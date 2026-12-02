import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const m0002_docs: Migration = {
  async up(db: Kysely<any>) {
    // Docs (DOCS-2, docs/suite/docs.md §2): one row per item of a collection's page tree. `slug` is
    // unique within its collection (archived docs included, so a link never changes target), and
    // `position` is sparse like task positions. `content` is markdown for pages, JSON for diagrams
    // and null for files; `asset_id` is a file doc's asset (DOCS-4), text with no foreign key yet.
    await db.schema
      .createTable("docs")
      .addColumn("id", "text", (c) => c.primaryKey())
      .addColumn("collection_id", "text", (c) => c.notNull().references("collections.id"))
      .addColumn("parent_id", "text", (c) => c.references("docs.id"))
      .addColumn("position", "integer", (c) => c.notNull())
      .addColumn("slug", "text", (c) => c.notNull())
      .addColumn("kind", "text", (c) => c.notNull())
      .addColumn("title", "text", (c) => c.notNull())
      .addColumn("content", "text")
      .addColumn("asset_id", "text")
      .addColumn("version", "integer", (c) => c.notNull())
      .addColumn("created_by", "text", (c) => c.notNull())
      .addColumn("updated_by", "text", (c) => c.notNull())
      .addColumn("created_at", "text", (c) => c.notNull())
      .addColumn("updated_at", "text", (c) => c.notNull())
      .addColumn("archived_at", "text")
      .execute();
    await db.schema.createIndex("docs_collection_slug_idx").on("docs").columns(["collection_id", "slug"]).unique().execute();
    await db.schema.createIndex("docs_tree_idx").on("docs").columns(["collection_id", "parent_id", "position"]).execute();
  },
};
