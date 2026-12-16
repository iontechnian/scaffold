import { invalid, notFound } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import type { RunRepository } from "./run.repository.js";
import type { RunsTable } from "./run.table.js";

const ID = /^run_[0-9a-z]+$/;
/** How to find a run, for NOT_FOUND and VALIDATION hints. */
export const FIND_RUN_HINT = "Pass the run's id (run_...): GET /api/runs?task=<REF> lists a task's runs, GET /api/runners/<runner>/runs a runner's open ones.";

/** A run by its id. VALIDATION when the string can't be one, NOT_FOUND when no run has it. */
export async function resolveRun(rows: RunRepository, db: Db, ref: string): Promise<RunsTable> {
  const id = ref.trim();
  if (!ID.test(id)) throw invalid(`"${ref}" is not a run id.`, FIND_RUN_HINT);
  const row = await rows.byId(db, id);
  if (!row) throw notFound(`Run "${id}"`, FIND_RUN_HINT);
  return row;
}
