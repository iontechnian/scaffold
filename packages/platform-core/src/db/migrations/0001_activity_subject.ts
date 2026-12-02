import { PostgresAdapter, sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

/**
 * Activity subjects (PLAT-4, docs/suite/platform.md §6): a nullable `subject` column holding the
 * URI of what an entry is about (`task://tsk_...`, `doc://arch/overview`), and an index that serves
 * `get_activity`'s exact and prefix filters, which match with `like` (see activity-subject-filter.ts).
 *
 * The column and the query are dialect-neutral; the index can't be, because neither dialect uses
 * a plain index for `like` (decisions.md D26): Postgres needs the `text_pattern_ops` operator class
 * (with a collation such as en_US, ordinary btree order isn't byte order), and SQLite, whose `like`
 * ignores ASCII case, needs the index to be `collate nocase`. Old rows keep a null subject.
 */
export const m0001_activity_subject: Migration = {
  async up(db: Kysely<any>) {
    await db.schema.alterTable("activity").addColumn("subject", "text").execute();
    const column = db.getExecutor().adapter instanceof PostgresAdapter ? sql`subject text_pattern_ops` : sql`subject collate nocase`;
    await db.schema.createIndex("activity_subject_idx").on("activity").expression(column).execute();
  },
};
