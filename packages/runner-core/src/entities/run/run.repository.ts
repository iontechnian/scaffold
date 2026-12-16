import type { Db } from "../../shared/db.js";
import { OPEN_RUN_STATUSES } from "./run-status.js";
import type { RunsTable } from "./run.table.js";

/** Run rows. Stateless; every method takes the executor. */
export class RunRepository {
  byId(db: Db, id: string): Promise<RunsTable | undefined> {
    return db.selectFrom("runs").selectAll().where("id", "=", id).executeTakeFirst();
  }

  /** A task's runs, by attempt. */
  ofTask(db: Db, taskId: string): Promise<RunsTable[]> {
    return db.selectFrom("runs").selectAll().where("task_id", "=", taskId).orderBy("attempt").execute();
  }

  /** A runner's open runs (`active`, `waiting`), oldest first; indexed on `(runner_id, status)`. */
  openOfRunner(db: Db, runnerId: string): Promise<RunsTable[]> {
    return db.selectFrom("runs").selectAll().where("runner_id", "=", runnerId).where("status", "in", [...OPEN_RUN_STATUSES]).orderBy("opened_at").orderBy("id").execute();
  }

  /** The highest attempt number of a task's runs, 0 when it has none. */
  async lastAttempt(db: Db, taskId: string): Promise<number> {
    const row = await db.selectFrom("runs").select((eb) => eb.fn.max("attempt").as("n")).where("task_id", "=", taskId).executeTakeFirst();
    return Number(row?.n ?? 0);
  }

  /** Inserts a run; false when another took its attempt number meanwhile (an insert ignoring the conflict, both dialects). */
  async insert(db: Db, row: RunsTable): Promise<boolean> {
    const res = await db.insertInto("runs").values(row).onConflict((oc) => oc.columns(["task_id", "attempt"]).doNothing()).returning("id").executeTakeFirst();
    return res !== undefined;
  }

  async update(db: Db, id: string, set: Partial<Omit<RunsTable, "id">>): Promise<void> {
    await db.updateTable("runs").set(set).where("id", "=", id).execute();
  }
}
