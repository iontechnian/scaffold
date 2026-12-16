import { ScaffoldError, type ActorScope } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import type { RunnerRepository } from "../runner/runner.repository.js";
import type { RunnersTable } from "../runner/runner.table.js";
import { resolveRun } from "./run-ref.js";
import { isOpenRun } from "./run-status.js";
import type { RunRepository } from "./run.repository.js";
import type { RunsTable } from "./run.table.js";

/** FORBIDDEN unless the caller is the actor that registered the runner (decisions.md D77 (2), D78 (1)). */
export function requireRunnerActor(scope: ActorScope, runner: RunnersTable, doing: string): void {
  if (runner.actor_id !== scope.actor.id) {
    throw new ScaffoldError(
      "FORBIDDEN",
      `${doing}: runner "${runner.name}" is registered by ${runner.actor_id}, not ${scope.actor.id}.`,
      `Only the runner itself writes its runs: call with the token it registered with (${runner.actor_id}'s).`,
    );
  }
}

/**
 * A run its runner's actor may write: resolved, the caller checked, and (with `open`) still `active`
 * or `waiting`, since stages and decisions are recorded only while a run is going (D78 (4)). Locks the
 * run's row for the rest of the transaction, so `db` must be the write's `trx`.
 */
export async function writableRun(
  db: Db,
  scope: ActorScope,
  runs: RunRepository,
  runners: RunnerRepository,
  ref: string,
  doing: string,
  opts: { open?: boolean } = {},
): Promise<{ run: RunsTable; runner: RunnersTable }> {
  // Lock the run first, so every write to one run (status, stages, decisions) runs one after another
  // and decides from its current row (D78 (3), (4)).
  await runs.lock(db, ref.trim());
  const run = await resolveRun(runs, db, ref);
  const runner = await runners.byId(db, run.runner_id);
  if (!runner) throw new ScaffoldError("CONFLICT", `${doing}: the runner of run ${run.id} no longer exists.`, "Open a new run with a registered runner (POST /api/runners/<runner>/runs).");
  requireRunnerActor(scope, runner, doing);
  if (opts.open && !isOpenRun(run.status)) {
    throw new ScaffoldError("CONFLICT", `${doing}: run ${run.id} has ended (${run.status}).`, "Stages and decisions are recorded only on an active or waiting run; open a new run for another attempt (POST /api/runners/<runner>/runs).");
  }
  return { run, runner };
}
