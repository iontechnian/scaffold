import type { Migration } from "kysely/migration";
import { m0001_runners } from "./0001_runners.js";
import { m0002_runs } from "./0002_runs.js";
import { m0003_sandboxes } from "./0003_sandboxes.js";
import { m0004_runner_budgets } from "./0004_runner_budgets.js";

/**
 * The runner module's migrations, keyed by the name the database records, each prefixed `runner/`
 * (platform.md §4). They run after every earlier module's (decisions.md D25), so they may rely on
 * the platform's tables but not on Tasker's. Add `NNNN_name.ts` next to this file and register it
 * here as `"runner/NNNN_name"`; never edit a merged migration.
 *
 * Each migration runs inside its pass's transaction (decisions.md D29): it can't call `db.transaction()`.
 */
export const migrations: Record<string, Migration> = {
  "runner/0001_runners": m0001_runners,
  "runner/0002_runs": m0002_runs,
  "runner/0003_sandboxes": m0003_sandboxes,
  "runner/0004_runner_budgets": m0004_runner_budgets,
};
