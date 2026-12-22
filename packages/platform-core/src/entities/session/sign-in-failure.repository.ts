import { sql } from "kysely";
import type { Db } from "../../shared/db.js";

/** The `sign_in_failures` table (PLAT-25). Stateless; every method takes the executor. */
export class SignInFailureRepository {
  /** The latest lock among these keys, if any is locked after `now`. */
  async lockedUntil(db: Db, keys: string[], now: string): Promise<Date | null> {
    if (keys.length === 0) return null;
    const row = await db
      .selectFrom("sign_in_failures")
      .select((eb) => eb.fn.max("locked_until").as("until"))
      .where("key", "in", keys)
      .where("locked_until", ">", new Date(now))
      .executeTakeFirst();
    return row?.until ? new Date(row.until as Date | string) : null;
  }

  /**
   * Count one more failure for a key and return its streak: 1 for a new key or one whose last
   * failure is before `forgetBefore`. One statement, so concurrent failures each count.
   */
  async recordFailure(db: Db, key: string, now: string, forgetBefore: string): Promise<number> {
    const row = await db
      .insertInto("sign_in_failures")
      .values({ key, failures: 1, last_failure_at: now, locked_until: null })
      .onConflict((oc) =>
        oc.column("key").doUpdateSet({
          failures: sql<number>`case when sign_in_failures.last_failure_at < ${forgetBefore} then 1 else sign_in_failures.failures + 1 end`,
          last_failure_at: now,
        }),
      )
      .returning("failures")
      .executeTakeFirstOrThrow();
    return row.failures;
  }

  async lock(db: Db, key: string, until: string) {
    await db.updateTable("sign_in_failures").set({ locked_until: until }).where("key", "=", key).execute();
  }

  async clear(db: Db, key: string) {
    await db.deleteFrom("sign_in_failures").where("key", "=", key).execute();
  }

  /** Delete the streaks that are forgotten and no longer locked. */
  async purge(db: Db, now: string, forgetBefore: string) {
    await db
      .deleteFrom("sign_in_failures")
      .where("last_failure_at", "<", new Date(forgetBefore))
      .where((eb) => eb.or([eb("locked_until", "is", null), eb("locked_until", "<=", new Date(now))]))
      .execute();
  }
}
