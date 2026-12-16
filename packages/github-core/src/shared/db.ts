import type { Db as PlatformDb } from "@scaffold/platform-core";
import type { GitHubDB } from "../db/schema.js";

/**
 * GitHub's database handle or transaction: platform-core's `Db` bound to `GitHubDB`. Repositories
 * take one as their first argument so they work inside `db.transaction().execute(trx => ...)`,
 * where only `trx` may be used.
 */
export type Db = PlatformDb<GitHubDB>;
