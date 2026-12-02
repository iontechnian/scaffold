import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const m0003_assets: Migration = {
  async up(db: Kysely<any>) {
    // Assets (DOCS-4, docs/suite/docs.md §2): a stored file's metadata. The bytes live in the blob
    // store under `sha256`, once per hash, however many assets share it. `sha256` and `size_bytes`
    // are null while an asset is `pending` (an upload not finished yet, DOCS-6); `width`/`height`
    // are known for images, `duration_ms` for video when it is cheap to read.
    await db.schema
      .createTable("assets")
      .addColumn("id", "text", (c) => c.primaryKey())
      .addColumn("sha256", "text")
      .addColumn("size_bytes", "integer")
      .addColumn("media_type", "text", (c) => c.notNull())
      .addColumn("filename", "text", (c) => c.notNull())
      .addColumn("title", "text")
      .addColumn("width", "integer")
      .addColumn("height", "integer")
      .addColumn("duration_ms", "integer")
      .addColumn("status", "text", (c) => c.notNull())
      .addColumn("created_by", "text", (c) => c.notNull())
      .addColumn("created_at", "text", (c) => c.notNull())
      .execute();
    await db.schema.createIndex("assets_sha256_idx").on("assets").column("sha256").execute();
  },
};
