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

  /**
   * A runner's parked runs that are still their task's latest attempt (no run of the task, by any
   * runner, came after), oldest first: the questions it left for the person (runner.md §4), which a
   * new attempt answers.
   */
  latestParkedOfRunner(db: Db, runnerId: string): Promise<RunsTable[]> {
    return db
      .selectFrom("runs")
      .selectAll()
      .where("runner_id", "=", runnerId)
      .where("status", "=", "parked")
      .where(({ not, exists, selectFrom }) => not(exists(selectFrom("runs as later").select("later.id").whereRef("later.task_id", "=", "runs.task_id").whereRef("later.attempt", ">", "runs.attempt"))))
      .orderBy("opened_at")
      .orderBy("id")
      .execute();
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

  /**
   * Locks the row for the rest of the caller's transaction with a no-op UPDATE (dialect-neutral, no
   * FOR UPDATE, as github-core's space repo lock): on Postgres a concurrent writer of the same row waits
   * for the caller to commit; SQLite already runs one writer at a time. False when no row matched.
   */
  async lock(db: Db, id: string): Promise<boolean> {
    const res = await db.updateTable("runs").set((eb) => ({ status: eb.ref("status") })).where("id", "=", id).executeTakeFirst();
    return Number(res.numUpdatedRows) > 0;
  }

  async update(db: Db, id: string, set: Partial<Omit<RunsTable, "id">>): Promise<void> {
    await db.updateTable("runs").set(set).where("id", "=", id).execute();
  }
}
