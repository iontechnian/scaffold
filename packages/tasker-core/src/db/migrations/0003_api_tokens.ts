import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const m0003_api_tokens: Migration = {
  async up(db: Kysely<any>) {
    // Bearer tokens for network deployments (Docker): each token authenticates as one actor.
    await db.schema
      .createTable("api_tokens")
      .addColumn("id", "text", (c) => c.primaryKey())
      .addColumn("actor_id", "text", (c) => c.notNull().references("actors.id").onDelete("cascade"))
      .addColumn("label", "text")
      .addColumn("token_hash", "text", (c) => c.notNull().unique())
      .addColumn("created_at", "text", (c) => c.notNull())
      .addColumn("last_used_at", "text")
      .addColumn("revoked_at", "text")
      .execute();
    await db.schema.createIndex("api_tokens_actor_idx").on("api_tokens").column("actor_id").execute();
  },
};
