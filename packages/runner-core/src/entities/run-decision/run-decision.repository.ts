import type { Db } from "../../shared/db.js";
import type { RunDecisionsTable } from "./run-decision.table.js";

/** Run decision rows. Stateless; every method takes the executor. */
export class RunDecisionRepository {
  /** The decisions of these runs, each run's in the order they were taken. */
  async ofRuns(db: Db, runIds: readonly string[]): Promise<RunDecisionsTable[]> {
    if (!runIds.length) return [];
    return db.selectFrom("run_decisions").selectAll().where("run_id", "in", runIds).orderBy("run_id").orderBy("created_at").orderBy("id").execute();
  }

  async insert(db: Db, row: RunDecisionsTable): Promise<void> {
    await db.insertInto("run_decisions").values(row).execute();
  }
}
