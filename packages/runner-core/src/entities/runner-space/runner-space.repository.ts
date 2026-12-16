import type { Db } from "../../shared/db.js";
import type { RunnerSpacesTable } from "./runner-space.table.js";

/** Runner space rows. Stateless; every method takes the executor. */
export class RunnerSpaceRepository {
  /** The assignments of these runners, in assignment order. */
  async ofRunners(db: Db, runnerIds: readonly string[]): Promise<RunnerSpacesTable[]> {
    if (!runnerIds.length) return [];
    return db.selectFrom("runner_spaces").selectAll().where("runner_id", "in", runnerIds).orderBy("assigned_at").orderBy("space_id").execute();
  }

  /** Assigns a space; false when it already was (an insert ignoring the conflict, both dialects). */
  async insert(db: Db, row: RunnerSpacesTable): Promise<boolean> {
    const res = await db
      .insertInto("runner_spaces")
      .values(row)
      .onConflict((oc) => oc.columns(["runner_id", "space_id"]).doNothing())
      .returning("runner_id")
      .executeTakeFirst();
    return res !== undefined;
  }

  /** Unassigns a space; false when it wasn't assigned. */
  async delete(db: Db, runnerId: string, spaceId: string): Promise<boolean> {
    const res = await db.deleteFrom("runner_spaces").where("runner_id", "=", runnerId).where("space_id", "=", spaceId).executeTakeFirst();
    return Number(res.numDeletedRows) > 0;
  }

  /** Drops every space of a runner, for removing it. */
  async deleteOfRunner(db: Db, runnerId: string): Promise<void> {
    await db.deleteFrom("runner_spaces").where("runner_id", "=", runnerId).execute();
  }
}
