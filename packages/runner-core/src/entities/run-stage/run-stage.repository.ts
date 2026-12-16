import type { Db } from "../../shared/db.js";
import type { RunStagesTable } from "./run-stage.table.js";

/** Run stage rows. Stateless; every method takes the executor. */
export class RunStageRepository {
  byId(db: Db, id: string): Promise<RunStagesTable | undefined> {
    return db.selectFrom("run_stages").selectAll().where("id", "=", id).executeTakeFirst();
  }

  /** The stages of these runs, each run's in order. */
  async ofRuns(db: Db, runIds: readonly string[]): Promise<RunStagesTable[]> {
    if (!runIds.length) return [];
    return db.selectFrom("run_stages").selectAll().where("run_id", "in", runIds).orderBy("run_id").orderBy("seq").execute();
  }

  /** The run's stage still running, if any. */
  running(db: Db, runId: string): Promise<RunStagesTable | undefined> {
    return db.selectFrom("run_stages").selectAll().where("run_id", "=", runId).where("status", "=", "running").executeTakeFirst();
  }

  /** The highest `seq` of a run's stages, 0 when it has none. */
  async lastSeq(db: Db, runId: string): Promise<number> {
    const row = await db.selectFrom("run_stages").select((eb) => eb.fn.max("seq").as("n")).where("run_id", "=", runId).executeTakeFirst();
    return Number(row?.n ?? 0);
  }

  /** Inserts a stage; false when another took its `seq` meanwhile (an insert ignoring the conflict, both dialects). */
  async insert(db: Db, row: RunStagesTable): Promise<boolean> {
    const res = await db.insertInto("run_stages").values(row).onConflict((oc) => oc.columns(["run_id", "seq"]).doNothing()).returning("id").executeTakeFirst();
    return res !== undefined;
  }

  async update(db: Db, id: string, set: Partial<Omit<RunStagesTable, "id" | "run_id">>): Promise<void> {
    await db.updateTable("run_stages").set(set).where("id", "=", id).execute();
  }
}
