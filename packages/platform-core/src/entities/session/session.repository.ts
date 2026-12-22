import type { Db } from "../../shared/db.js";

/** A stored session with its user, as authentication reads it. */
export interface SessionRow {
  actor_id: string;
  kind: string;
  display_name: string | null;
  role: string;
  disabled: boolean;
  expires_at: Date;
  last_seen_at: Date;
  actor_last_seen_at: string | null;
}

/** The `sessions` table. Stateless; every method takes the executor and a session's hashed id. */
export class SessionRepository {
  async create(db: Db, row: { id_hash: string; actor_id: string; now: string; expires_at: string; user_agent: string | null }) {
    await db
      .insertInto("sessions")
      .values({ id_hash: row.id_hash, actor_id: row.actor_id, created_at: row.now, last_seen_at: row.now, expires_at: row.expires_at, user_agent: row.user_agent })
      .execute();
  }

  async find(db: Db, idHash: string): Promise<SessionRow | null> {
    const row = await db
      .selectFrom("sessions as s")
      .innerJoin("user_credentials as u", "u.actor_id", "s.actor_id")
      .innerJoin("actors as a", "a.id", "s.actor_id")
      .select(["s.actor_id", "a.kind", "a.display_name", "u.role", "u.disabled", "s.expires_at", "s.last_seen_at", "a.last_seen_at as actor_last_seen_at"])
      .where("s.id_hash", "=", idHash)
      .executeTakeFirst();
    return row ?? null;
  }

  async renew(db: Db, idHash: string, now: string, expiresAt: string) {
    await db.updateTable("sessions").set({ last_seen_at: now, expires_at: expiresAt }).where("id_hash", "=", idHash).execute();
  }

  /** Delete one session; whether it existed (and belonged to `actor`, when given). */
  async delete(db: Db, idHash: string, actor?: string): Promise<boolean> {
    let q = db.deleteFrom("sessions").where("id_hash", "=", idHash);
    if (actor !== undefined) q = q.where("actor_id", "=", actor);
    return Number((await q.executeTakeFirst()).numDeletedRows) > 0;
  }

  /** Delete every session of `actor`, except the one hashed `keep`; how many were deleted. */
  async deleteForActor(db: Db, actor: string, keep?: string): Promise<number> {
    let q = db.deleteFrom("sessions").where("actor_id", "=", actor);
    if (keep !== undefined) q = q.where("id_hash", "!=", keep);
    return Number((await q.executeTakeFirst()).numDeletedRows);
  }

  /** Forget sessions that have expired (housekeeping, done on sign-in; an expired session never authenticates). */
  async purgeExpired(db: Db, now: string) {
    await db.deleteFrom("sessions").where("expires_at", "<=", new Date(now)).execute();
  }
}
