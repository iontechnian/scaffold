import { sql } from "kysely";
import type { Db } from "../../shared/db.js";

/** A stored request, with the approver's name when it was decided. */
export interface CliLoginRow {
  device_code_hash: string;
  user_code: string;
  label: string | null;
  client_address: string | null;
  user_agent: string | null;
  created_at: Date;
  expires_at: Date;
  decision: "approved" | "denied" | null;
  decided_by: string | null;
  decided_at: Date | null;
  role: string | null;
}

/** The `cli_logins` table (PLAT-22). Stateless; every method takes the executor. */
export class CliLoginRepository {
  /** Insert a request; false when its user code is taken (the caller draws another). */
  async create(db: Db, row: { device_code_hash: string; user_code: string; label: string | null; client_address: string | null; user_agent: string | null; now: string; expires_at: string }): Promise<boolean> {
    const res = await db
      .insertInto("cli_logins")
      .values({ device_code_hash: row.device_code_hash, user_code: row.user_code, label: row.label, client_address: row.client_address, user_agent: row.user_agent, created_at: row.now, expires_at: row.expires_at })
      .onConflict((oc) => oc.column("user_code").doNothing())
      .executeTakeFirst();
    return Number(res.numInsertedOrUpdatedRows ?? 0) > 0;
  }

  /** Requests still waiting for a person: from `address`, from unknown addresses (null), or all (undefined). */
  async countPending(db: Db, now: string, address?: string | null): Promise<number> {
    let q = db.selectFrom("cli_logins").select((eb) => eb.fn.countAll<string>().as("n")).where("decision", "is", null).where("expires_at", ">", new Date(now));
    if (address === null) q = q.where("client_address", "is", null);
    else if (address !== undefined) q = q.where("client_address", "=", address);
    return Number((await q.executeTakeFirstOrThrow()).n);
  }

  async byUserCode(db: Db, userCode: string): Promise<CliLoginRow | null> {
    return (await db.selectFrom("cli_logins").selectAll().where("user_code", "=", userCode).executeTakeFirst()) ?? null;
  }

  async byDeviceCode(db: Db, hash: string): Promise<CliLoginRow | null> {
    return (await db.selectFrom("cli_logins").selectAll().where("device_code_hash", "=", hash).executeTakeFirst()) ?? null;
  }

  /**
   * Record a person's decision on a request still waiting and unexpired; whether it was. Only one
   * of two concurrent decisions wins. `expires_at` gives the CLI time to collect the answer.
   */
  async decide(db: Db, userCode: string, d: { decision: "approved" | "denied"; by: string; now: string; role: string | null; label: string | null; expires_at: string }): Promise<boolean> {
    const res = await db
      .updateTable("cli_logins")
      .set({ decision: d.decision, decided_by: d.by, decided_at: d.now, role: d.role, label: d.label, expires_at: d.expires_at })
      .where("user_code", "=", userCode)
      .where("decision", "is", null)
      .where("expires_at", ">", new Date(d.now))
      .executeTakeFirst();
    return Number(res.numUpdatedRows) > 0;
  }

  /** Delete a decided request and return it, so only one poll collects its answer. */
  async take(db: Db, hash: string): Promise<CliLoginRow | null> {
    return (await db.deleteFrom("cli_logins").where("device_code_hash", "=", hash).where("decision", "is not", null).returningAll().executeTakeFirst()) ?? null;
  }

  async delete(db: Db, hash: string): Promise<void> {
    await db.deleteFrom("cli_logins").where("device_code_hash", "=", hash).execute();
  }

  /** Wait for the transaction-level advisory lock `key` (released at commit or rollback). */
  async lock(db: Db, key: number): Promise<void> {
    await sql`select pg_advisory_xact_lock(${key})`.execute(db);
  }

  /** Forget expired requests (housekeeping, done when a request starts; an expired one is never approved or collected). */
  async purgeExpired(db: Db, now: string): Promise<void> {
    await db.deleteFrom("cli_logins").where("expires_at", "<=", new Date(now)).execute();
  }
}
