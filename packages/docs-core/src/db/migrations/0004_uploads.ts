import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const m0004_uploads: Migration = {
  async up(db: Kysely<any>) {
    // Uploads (DOCS-6, docs/suite/docs.md §4): a one-time upload URL for a pending asset. Only the
    // sha256 of the URL's secret is stored, like API tokens. `max_bytes` is the size limit when the
    // upload was requested; `media_type` the type the content must have. `completed_at` is set once,
    // by the PUT that stored the content; `created_by` and `via` are who requested it, to whom the
    // PUT (which carries no bearer token) is attributed.
    await db.schema
      .createTable("uploads")
      .addColumn("id", "text", (c) => c.primaryKey())
      .addColumn("token_hash", "text", (c) => c.notNull())
      .addColumn("asset_id", "text", (c) => c.notNull())
      .addColumn("max_bytes", "integer", (c) => c.notNull())
      .addColumn("media_type", "text", (c) => c.notNull())
      .addColumn("expires_at", "text", (c) => c.notNull())
      .addColumn("completed_at", "text")
      .addColumn("created_by", "text", (c) => c.notNull())
      .addColumn("via", "text")
      .addColumn("created_at", "text", (c) => c.notNull())
      .execute();
    // One upload per asset; reading a pending asset looks its upload up by asset.
    await db.schema.createIndex("uploads_asset_idx").on("uploads").column("asset_id").unique().execute();
  },
};
