import type { Db } from "../../shared/db.js";

/** A key's streak as a claim leaves it. */
export interface SignInClaim {
  /** The streak including this attempt. */
  attempts: number;
  /** The lock this attempt set (it applies to the attempts after it), if it reached the threshold. */
  locked_until: Date | null;
}

/** The `sign_in_attempts` table (PLAT-25). Stateless; every method takes the executor. */
export class SignInAttemptRepository {
  /**
   * The key's row, created empty if missing and locked (`FOR UPDATE`) until the transaction ends,
   * so concurrent claims of one key take turns. Null fields mean the row was just created.
   */
  async lockRow(db: Db, key: string, now: string) {
    await db.insertInto("sign_in_attempts").values({ key, attempts: 0, last_attempt_at: now, locked_until: null }).onConflict((oc) => oc.column("key").doNothing()).execute();
    return db.selectFrom("sign_in_attempts").select(["attempts", "last_attempt_at", "locked_until"]).where("key", "=", key).forUpdate().executeTakeFirstOrThrow();
  }

  async update(db: Db, key: string, row: { attempts: number; last_attempt_at: string; locked_until: string | null }) {
    await db.updateTable("sign_in_attempts").set(row).where("key", "=", key).execute();
  }

  async clear(db: Db, key: string) {
    await db.deleteFrom("sign_in_attempts").where("key", "=", key).execute();
  }

  /**
   * Clear a key's streak after a success only if it has at most `threshold` attempts, the success
   * included: fewer than `threshold` failures, so it was never locked for failing.
   */
  async clearUpTo(db: Db, key: string, threshold: number) {
    await db.deleteFrom("sign_in_attempts").where("key", "=", key).where("attempts", "<=", threshold).execute();
  }

  /** Delete the streaks that are forgotten and no longer locked. */
  async purge(db: Db, now: string, forgetBefore: string) {
    await db
      .deleteFrom("sign_in_attempts")
      .where("last_attempt_at", "<", new Date(forgetBefore))
      .where((eb) => eb.or([eb("locked_until", "is", null), eb("locked_until", "<=", new Date(now))]))
      .execute();
  }
}
