import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const m0001_github: Migration = {
  async up(db: Kysely<any>) {
    // The instance's GitHub connection (GH-3, docs/suite/github.md §3, decisions.md D63): one row,
    // id `github`. The token is stored only sealed by platform-core's SecretBox (`token_sealed`),
    // with the id of the key it was sealed under (`key_id`), so a changed SCAFFOLD_SECRET_KEY shows
    // as `locked` rather than as a decryption failure. `scopes` is a JSON array (classic tokens only).
    await db.schema
      .createTable("github_connection")
      .addColumn("id", "text", (c) => c.primaryKey())
      .addColumn("token_sealed", "text", (c) => c.notNull())
      .addColumn("key_id", "text", (c) => c.notNull())
      .addColumn("login", "text", (c) => c.notNull())
      .addColumn("token_last4", "text", (c) => c.notNull())
      .addColumn("scopes", "text")
      .addColumn("expires_at", "text")
      .addColumn("connected_by", "text", (c) => c.notNull())
      .addColumn("connected_at", "text", (c) => c.notNull())
      .addColumn("verified_at", "text", (c) => c.notNull())
      .execute();
  },
};
