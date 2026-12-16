import type { Db } from "../../shared/db.js";
import type { SandboxDefinitionsTable } from "./sandbox.table.js";

/** Sandbox definition rows. Stateless; every method takes the executor. */
export class SandboxRepository {
  byId(db: Db, id: string): Promise<SandboxDefinitionsTable | undefined> {
    return db.selectFrom("sandbox_definitions").selectAll().where("id", "=", id).executeTakeFirst();
  }

  byName(db: Db, name: string): Promise<SandboxDefinitionsTable | undefined> {
    return db.selectFrom("sandbox_definitions").selectAll().where("name", "=", name).executeTakeFirst();
  }

  /** Definitions by id or name, for a batch of links. */
  async find(db: Db, ids: readonly string[], names: readonly string[]): Promise<SandboxDefinitionsTable[]> {
    if (!ids.length && !names.length) return [];
    return db
      .selectFrom("sandbox_definitions")
      .selectAll()
      .where((eb) => eb.or([...(ids.length ? [eb("id", "in", ids)] : []), ...(names.length ? [eb("name", "in", names)] : [])]))
      .execute();
  }

  all(db: Db): Promise<SandboxDefinitionsTable[]> {
    return db.selectFrom("sandbox_definitions").selectAll().orderBy("name").execute();
  }

  /** Inserts a new definition; false when another one has the name (an insert ignoring the conflict, both dialects). */
  async insert(db: Db, row: SandboxDefinitionsTable): Promise<boolean> {
    const res = await db.insertInto("sandbox_definitions").values(row).onConflict((oc) => oc.column("name").doNothing()).returning("id").executeTakeFirst();
    return res !== undefined;
  }

  /**
   * Locks the row for the rest of the caller's transaction with a no-op UPDATE (dialect-neutral, as
   * `RunnerRepository.lock`): on Postgres a concurrent edit of the same definition waits for the
   * caller to commit. False when no row matched.
   */
  async lock(db: Db, id: string): Promise<boolean> {
    const res = await db.updateTable("sandbox_definitions").set((eb) => ({ name: eb.ref("name") })).where("id", "=", id).executeTakeFirst();
    return Number(res.numUpdatedRows) > 0;
  }

  /**
   * Writes an edit if the row is still at `version`; false otherwise. The version check makes
   * concurrent edits one after another: the second one's UPDATE waits on Postgres, then matches nothing.
   */
  async update(db: Db, id: string, version: number, set: Partial<Omit<SandboxDefinitionsTable, "id" | "name">>): Promise<boolean> {
    const res = await db.updateTable("sandbox_definitions").set(set).where("id", "=", id).where("version", "=", version).executeTakeFirst();
    return Number(res.numUpdatedRows) > 0;
  }
}
