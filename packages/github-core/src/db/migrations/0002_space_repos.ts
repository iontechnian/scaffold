import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const m0002_space_repos: Migration = {
  async up(db: Kysely<any>) {
    // A space's GitHub repository (GH-4, docs/suite/github.md §4, decisions.md D64): one per space,
    // keyed by Tasker's space id; several spaces may share a repo, hence the index on repo_id, which
    // sync (GH-7) groups spaces by. repo_id is GitHub's numeric id as text, so a rename keeps it.
    await db.schema
      .createTable("github_space_repos")
      .addColumn("space_id", "text", (c) => c.primaryKey())
      .addColumn("repo_id", "text", (c) => c.notNull())
      .addColumn("owner", "text", (c) => c.notNull())
      .addColumn("name", "text", (c) => c.notNull())
      .addColumn("default_branch", "text", (c) => c.notNull())
      .addColumn("set_by", "text", (c) => c.notNull())
      .addColumn("set_at", "text", (c) => c.notNull())
      .execute();
    await db.schema.createIndex("github_space_repos_repo_idx").on("github_space_repos").column("repo_id").execute();
  },
};
