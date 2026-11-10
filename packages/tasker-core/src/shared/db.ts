import type { Kysely } from "kysely";
import type { DB } from "../db/schema.js";

/**
 * A database handle or a transaction. Repositories and helpers take one as their first argument
 * so they work inside `db.transaction().execute(trx => ...)`, where only `trx` may be used
 * (touching the root handle there deadlocks the SQLite dialect).
 */
export type Db = Kysely<DB>;
