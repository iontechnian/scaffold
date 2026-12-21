import type { Kysely } from "kysely";
import type { PlatformDB } from "../db/schema.js";

/**
 * A database handle or a transaction. Repositories and helpers take one as their first argument
 * so they work inside `db.transaction().execute(trx => ...)`, where only `trx` may be used
 * (the root handle runs on another pooled connection, outside the transaction, and can wait on its locks).
 *
 * Generic over the module's database type, which must include the platform tables. A module binds
 * it once (tasker-core: `type Db = PlatformDb<DB>` in its `shared/db.ts`); platform code uses the
 * default, `Db<PlatformDB>`. See docs/suite/platform.md §2.
 */
export type Db<D extends PlatformDB = PlatformDB> = Kysely<D>;

/**
 * Hands a module's handle or transaction to platform code. A module's `DB` extends `PlatformDB`,
 * so this is the same object seen through fewer tables; it's needed because Kysely's
 * `Transaction<D>` isn't assignable to `Kysely<PlatformDB>` even though `Kysely<D>` is.
 */
export function asPlatformDb<D extends PlatformDB>(db: Db<D>): Db {
  return db as unknown as Db;
}
