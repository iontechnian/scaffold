import type { Db as PlatformDb } from "@scaffold/platform-core";
import type { DocsDB } from "../db/schema.js";

/**
 * Docs' database handle or transaction: platform-core's `Db` bound to Docs' `DocsDB` (which extends
 * `PlatformDB`). Repositories take one as their first argument so they work inside
 * `db.transaction().execute(trx => ...)`, where only `trx` may be used (the root handle runs on
 * another pooled connection, outside the transaction).
 */
export type Db = PlatformDb<DocsDB>;
