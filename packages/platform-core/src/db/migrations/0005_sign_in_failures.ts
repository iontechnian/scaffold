import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

/**
 * The sign-in throttle (PLAT-25): one row per throttled key, a username's or a client address's,
 * stored as the sha256 of `user:<username>` or `ip:<address>` (so a password typed into the username
 * field is never stored), with its current streak of failed attempts, the last one's time and the
 * lock it earned. Rows are purged once their streak is forgotten (`session/sign-in-throttle.ts`).
 */
export const m0005_sign_in_failures: Migration = {
  async up(db: Kysely<any>) {
    await db.schema
      .createTable("sign_in_failures")
      .addColumn("key", "text", (c) => c.primaryKey())
      .addColumn("failures", "integer", (c) => c.notNull())
      .addColumn("last_failure_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
      .addColumn("locked_until", "timestamptz")
      .execute();
    await db.schema.createIndex("sign_in_failures_last").on("sign_in_failures").column("last_failure_at").execute();
  },
};
