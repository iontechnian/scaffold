import { PostgresAdapter, SqliteAdapter, sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";
import { ScaffoldError } from "../../shared/errors.js";

/**
 * Activity subjects (PLAT-4, docs/suite/platform.md §6): a nullable `subject` column holding the
 * URI of what an entry is about (`task://tsk_...`, `doc://arch/overview`), and an index that serves
 * `get_activity`'s exact and prefix filters, which match with `like` (see activity-subject-filter.ts).
 *
 * The column and the query are dialect-neutral; the index can't be, because neither dialect uses
 * a plain index for `like` (decisions.md D28): Postgres needs the `text_pattern_ops` operator class
 * (with a collation such as en_US, ordinary btree order isn't byte order), and SQLite, whose `like`
 * ignores ASCII case, needs the index to be `collate nocase`. Any other dialect is refused rather
 * than given one of these by default. Old rows keep a null subject.
 */
export const m0001_activity_subject: Migration = {
  async up(db: Kysely<any>) {
    const adapter = db.getExecutor().adapter;
    let column;
    if (adapter instanceof PostgresAdapter) column = sql`subject text_pattern_ops`;
    else if (adapter instanceof SqliteAdapter) column = sql`subject collate nocase`;
    else {
      throw new ScaffoldError(
        "VALIDATION",
        `Migration platform/0001_activity_subject has no index definition for this database (${adapter.constructor.name}).`,
        "Use a SQLite or Postgres database URL (sqlite:... or postgres://...); the activity subject index is defined only for those (decisions.md D28).",
      );
    }
    await db.schema.alterTable("activity").addColumn("subject", "text").execute();
    await db.schema.createIndex("activity_subject_idx").on("activity").expression(column).execute();
  },
};
