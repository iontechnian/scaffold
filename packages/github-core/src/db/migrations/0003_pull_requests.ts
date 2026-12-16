import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const m0003_pull_requests: Migration = {
  async up(db: Kysely<any>) {
    // Pull requests scaffold has seen (GH-5, docs/suite/github.md §5, decisions.md D65): one row per
    // PR, unique per repository (GitHub's id, as text, so a rename keeps it) and number. The body
    // isn't kept, only the refs found in it (body_refs, JSON). draft is 0/1; times are ISO text.
    await db.schema
      .createTable("github_pull_requests")
      .addColumn("id", "text", (c) => c.primaryKey())
      .addColumn("repo_id", "text", (c) => c.notNull())
      .addColumn("owner", "text", (c) => c.notNull())
      .addColumn("name", "text", (c) => c.notNull())
      .addColumn("number", "integer", (c) => c.notNull())
      .addColumn("url", "text", (c) => c.notNull())
      .addColumn("title", "text", (c) => c.notNull())
      .addColumn("body_refs", "text", (c) => c.notNull())
      .addColumn("state", "text", (c) => c.notNull())
      .addColumn("draft", "integer", (c) => c.notNull())
      .addColumn("head_branch", "text", (c) => c.notNull())
      .addColumn("base_branch", "text", (c) => c.notNull())
      .addColumn("author", "text")
      .addColumn("review_decision", "text")
      .addColumn("checks", "text")
      .addColumn("merged_at", "text")
      .addColumn("closed_at", "text")
      .addColumn("gh_updated_at", "text", (c) => c.notNull())
      .addColumn("synced_at", "text", (c) => c.notNull())
      .addUniqueConstraint("github_pull_requests_repo_number_key", ["repo_id", "number"])
      .execute();

    // Which tasks a PR belongs to: auto (found in its branch, title or body) or manual. Removed links
    // are kept with `removed` set (unlinked: a tombstone; dropped: an auto link whose ref went away),
    // since GH-8's automation treats a removal as an event (acted_state, null until it has run).
    await db.schema
      .createTable("github_task_pull_requests")
      .addColumn("task_id", "text", (c) => c.notNull())
      .addColumn("pull_request_id", "text", (c) => c.notNull())
      .addColumn("source", "text", (c) => c.notNull())
      .addColumn("removed", "text")
      .addColumn("linked_by", "text", (c) => c.notNull())
      .addColumn("linked_at", "text", (c) => c.notNull())
      .addColumn("acted_state", "text")
      .addPrimaryKeyConstraint("github_task_pull_requests_pkey", ["task_id", "pull_request_id"])
      .execute();
    // The primary key serves reads by task; this one reads by PR (upsert recomputing a PR's links).
    await db.schema.createIndex("github_task_pull_requests_pr_idx").on("github_task_pull_requests").column("pull_request_id").execute();
  },
};
