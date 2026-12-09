import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const m0004_repo_sync: Migration = {
  async up(db: Kysely<any>) {
    // Sync state per repository (GH-7, docs/suite/github.md §6, decisions.md D66): keyed by GitHub's
    // repo id (several spaces may share a repo). `cursor` is the newest PR `updated_at` a complete pass
    // reached; `lease_until`/`lease_owner` let one process at a time sync the repo (taken with a
    // conditional update). Every column but the key is nullable ISO text or plain text.
    await db.schema
      .createTable("github_repo_sync")
      .addColumn("repo_id", "text", (c) => c.primaryKey())
      .addColumn("cursor", "text")
      .addColumn("last_synced_at", "text")
      .addColumn("last_error", "text")
      .addColumn("rate_limited_until", "text")
      .addColumn("lease_until", "text")
      .addColumn("lease_owner", "text")
      .execute();
  },
};
