import type { Db as PlatformDb } from "@scaffold/platform-core";
import type { DB } from "../db/schema.js";

/**
 * Tasker's database handle or transaction: platform-core's `Db` bound to Tasker's `DB` (which
 * extends `PlatformDB`). Repositories and helpers take one as their first argument so they work
 * inside `db.transaction().execute(trx => ...)`, where only `trx` may be used (the root handle
 * runs on another pooled connection, outside the transaction, and can wait on its locks).
 */
export type Db = PlatformDb<DB>;
