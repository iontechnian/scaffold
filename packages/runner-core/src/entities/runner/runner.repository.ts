import type { Db } from "../../shared/db.js";
import type { RunnersTable } from "./runner.table.js";

/** Runner rows. Stateless; every method takes the executor. */
export class RunnerRepository {
  byId(db: Db, id: string): Promise<RunnersTable | undefined> {
    return db.selectFrom("runners").selectAll().where("id", "=", id).executeTakeFirst();
  }

  byName(db: Db, name: string): Promise<RunnersTable | undefined> {
    return db.selectFrom("runners").selectAll().where("name", "=", name).executeTakeFirst();
  }

  /** Runners by id or name, for a batch of links. */
  async find(db: Db, ids: readonly string[], names: readonly string[]): Promise<RunnersTable[]> {
    if (!ids.length && !names.length) return [];
    return db
      .selectFrom("runners")
      .selectAll()
      .where((eb) => eb.or([...(ids.length ? [eb("id", "in", ids)] : []), ...(names.length ? [eb("name", "in", names)] : [])]))
      .execute();
  }

  all(db: Db): Promise<RunnersTable[]> {
    return db.selectFrom("runners").selectAll().orderBy("name").execute();
  }

  /** Inserts a new runner; false when another one took the name meanwhile (an insert ignoring the conflict, both dialects). */
  async insert(db: Db, row: RunnersTable): Promise<boolean> {
    const res = await db.insertInto("runners").values(row).onConflict((oc) => oc.column("name").doNothing()).returning("id").executeTakeFirst();
    return res !== undefined;
  }

  /**
   * Locks the row for the rest of the caller's transaction with a no-op UPDATE (dialect-neutral, no
   * FOR UPDATE, as github-core's space repo lock): on Postgres a concurrent writer of the same row waits
   * for the caller to commit; SQLite already runs one writer at a time. False when no row matched.
   */
  async lock(db: Db, id: string): Promise<boolean> {
    const res = await db.updateTable("runners").set((eb) => ({ name: eb.ref("name") })).where("id", "=", id).executeTakeFirst();
    return Number(res.numUpdatedRows) > 0;
  }

  async update(db: Db, id: string, set: Partial<Omit<RunnersTable, "id">>): Promise<void> {
    await db.updateTable("runners").set(set).where("id", "=", id).execute();
  }

  /** Deletes a runner's row (its spaces and runs are the caller's); false when none matched. */
  async delete(db: Db, id: string): Promise<boolean> {
    const res = await db.deleteFrom("runners").where("id", "=", id).executeTakeFirst();
    return Number(res.numDeletedRows) > 0;
  }

  /** Moves the heartbeat of a runner registered by this actor; false when none matched. */
  async beat(db: Db, id: string, actorId: string, at: string): Promise<boolean> {
    const res = await db.updateTable("runners").set({ last_heartbeat_at: at }).where("id", "=", id).where("actor_id", "=", actorId).executeTakeFirst();
    return Number(res.numUpdatedRows) > 0;
  }
}
