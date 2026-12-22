import { ScaffoldError } from "./errors.js";

/** Postgres's SQLSTATE for a unique violation (`unique_violation`). */
const UNIQUE_VIOLATION = "23505";

/**
 * Whether `error` is Postgres refusing a duplicate key, optionally on one constraint or unique
 * index (`constraint`: its name, e.g. `docs_collection_slug_idx`, or `collections_key_key` for a
 * column declared `unique()`). Read from the driver's error by shape (`code`, `constraint`), so
 * callers needn't import `pg`.
 */
export function isUniqueViolation(error: unknown, constraint?: string): boolean {
  if (typeof error !== "object" || error === null) return false;
  const e = error as { code?: unknown; constraint?: unknown };
  return e.code === UNIQUE_VIOLATION && (constraint === undefined || e.constraint === constraint);
}

/**
 * Runs `work` (usually the insert of a read-then-insert create) and turns a unique violation on
 * `constraint` into `conflict()`, the same CONFLICT the read would have thrown, hint included.
 * Two concurrent creates can both pass the read; the second insert then fails here instead of
 * surfacing as a raw database error (PLAT-13). Any other error is rethrown as it is.
 *
 * Inside a transaction the failed statement has aborted it, so the error must propagate out of
 * `transaction().execute` (it does: this throws), which rolls it back.
 */
export async function conflictOnDuplicate<T>(work: Promise<T> | (() => Promise<T>), conflict: () => ScaffoldError, constraint?: string): Promise<T> {
  try {
    return await (typeof work === "function" ? work() : work);
  } catch (error) {
    if (isUniqueViolation(error, constraint)) throw conflict();
    throw error;
  }
}
