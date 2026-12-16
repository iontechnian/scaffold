import { invalid, notFound } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { isRunnerName } from "./runner-name.js";
import type { RunnerRepository } from "./runner.repository.js";
import type { RunnersTable } from "./runner.table.js";

const ID = /^rnr_[0-9a-z]+$/;
/** How to find a runner, for NOT_FOUND hints. */
export const LIST_RUNNERS_HINT = "Name the runner by its name or id (GET /api/runners or `scaffold-admin runner list` lists them); a runner appears once it has registered (POST /api/runners).";

/** Splits `runner://x` to `x`; anything else is returned trimmed. */
export const runnerTarget = (ref: string) => {
  const r = ref.trim();
  return r.toLowerCase().startsWith("runner://") ? r.slice("runner://".length) : r;
};

/** Whether `target` (no scheme) can name a runner: its id or its name (in any case). */
export const isRunnerTarget = (target: string) => ID.test(target) || isRunnerName(target.toLowerCase());

/** A runner by its name, id or `runner://` link. VALIDATION when it can't name one, NOT_FOUND when none has it. */
export async function resolveRunner(rows: RunnerRepository, db: Db, ref: string): Promise<RunnersTable> {
  const target = runnerTarget(ref);
  if (!isRunnerTarget(target)) throw invalid(`"${ref}" is not a runner.`, LIST_RUNNERS_HINT);
  const row = ID.test(target) ? await rows.byId(db, target) : await rows.byName(db, target.toLowerCase());
  if (!row) throw notFound(`Runner "${target}"`, LIST_RUNNERS_HINT);
  return row;
}

export const isRunnerId = (s: string) => ID.test(s);

/**
 * Locks a resolved runner's row for the rest of the caller's transaction (`RunnerRepository.lock`)
 * and reads it again. NOT_FOUND when it was removed meanwhile (decisions.md D79), so a write that
 * waited on a removal doesn't go on with a runner that no longer exists.
 */
export async function lockRunner(rows: RunnerRepository, db: Db, runner: RunnersTable): Promise<RunnersTable> {
  const row = (await rows.lock(db, runner.id)) ? await rows.byId(db, runner.id) : undefined;
  if (!row) throw notFound(`Runner "${runner.name}"`, `It was removed just now. ${LIST_RUNNERS_HINT}`);
  return row;
}
