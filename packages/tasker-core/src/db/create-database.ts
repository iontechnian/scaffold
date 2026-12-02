import type { Kysely } from "kysely";
import { createDatabase as openDatabase, type DatabaseConfig } from "@scaffold/platform-core";
import type { DB } from "./schema.js";

/**
 * Opens a connection typed with Tasker's tables, as tasker-core's `createDatabase` did before the
 * connection code moved to platform-core (whose own default is the platform's tables only).
 */
export function createDatabase(config: DatabaseConfig): Promise<Kysely<DB>> {
  return openDatabase<DB>(config);
}
