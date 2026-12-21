import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

/**
 * Activity subjects (PLAT-4, docs/suite/platform.md §6): a nullable `subject` column holding the
 * URI of what an entry is about (`task://tsk_...`, `doc://arch/overview`), and an index that serves
 * `get_activity`'s exact and prefix filters, which match with `like` (see activity-subject-filter.ts).
 *
 * A plain index doesn't serve `like` (decisions.md D28): Postgres needs the `text_pattern_ops`
 * operator class (with a collation such as en_US, ordinary btree order isn't byte order). The
 * SQLite branch (`collate nocase`) was removed when scaffold became Postgres only (D86 (3)); what
 * this migration does on Postgres is unchanged. Old rows keep a null subject.
 */
export const m0001_activity_subject: Migration = {
  async up(db: Kysely<any>) {
    await db.schema.alterTable("activity").addColumn("subject", "text").execute();
    await db.schema.createIndex("activity_subject_idx").on("activity").expression(sql`subject text_pattern_ops`).execute();
  },
};
