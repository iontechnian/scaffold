import type { DatabaseConfig } from "../db/connection.js";
import type { PlatformDB } from "../db/schema.js";
import type { Clock } from "../shared/clock.js";
import type { Db } from "../shared/db.js";
import type { IdGenerator } from "../shared/ids.js";

/**
 * The root scope: what every actor on one database shares. `Scaffold.open` builds it once and hands
 * it to every module's `createServices`. A module binds `D` to its own `DB` (tasker-core:
 * `type Root = PlatformRoot<DB>`); the handle is the same one for every module.
 */
export interface Root<D extends PlatformDB = PlatformDB> {
  db: Db<D>;
  /** Human-readable database location (password masked), shown in get_overview. */
  location: string;
  /**
   * The database it was opened from (the resolved URL). A module that keeps files next to a SQLite
   * database reads it here (Docs' data dir, docs/suite/docs.md §3); it holds the password of a
   * Postgres URL, so never show it: `location` is the displayable form.
   */
  database: DatabaseConfig;
  clock: Clock;
  ids: IdGenerator;
}
