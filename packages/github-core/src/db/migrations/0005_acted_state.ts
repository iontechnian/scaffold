import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const m0005_acted_state: Migration = {
  async up(db: Kysely<any>) {
    // GH-8 (docs/suite/github.md §7, decisions.md D67): the PR automation acts on links whose current
    // value differs from acted_state. Links made before it existed (GH-5 to GH-7) are marked handled
    // at their current value, so turning a setting on doesn't act on old links: `removed` for an
    // unlinked or dropped link, else the PR's automation state (merged, closed, draft or ready).
    // Plain SQL that SQLite and Postgres both run; the literals keep the CASE's type text.
    await sql`
      UPDATE github_task_pull_requests SET acted_state = CASE
        WHEN removed IS NOT NULL THEN 'removed'
        ELSE (SELECT CASE WHEN p.state = 'merged' THEN 'merged' WHEN p.state = 'closed' THEN 'closed' WHEN p.draft = 1 THEN 'draft' ELSE 'ready' END
              FROM github_pull_requests p WHERE p.id = github_task_pull_requests.pull_request_id)
      END`.execute(db);
  },
};
