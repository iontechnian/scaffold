import type { Db } from "../../shared/db.js";
import type { RunsTable } from "../run/run.table.js";

/** The run columns a briefing shows. */
export type BriefingRunRow = Pick<RunsTable, "id" | "task_id" | "attempt" | "status" | "pr">;

/** Reads runs for briefings. Stateless; every method takes the executor. Read-only, so it stays beside the briefing rather than in the run entity. */
export class BriefingRunsRepository {
  /** The runs of these tasks, by task and attempt. */
  ofTasks(db: Db, taskIds: readonly string[]): Promise<BriefingRunRow[]> {
    if (!taskIds.length) return Promise.resolve([]);
    return db.selectFrom("runs").select(["id", "task_id", "attempt", "status", "pr"]).where("task_id", "in", [...new Set(taskIds)]).orderBy("task_id").orderBy("attempt").execute();
  }
}
