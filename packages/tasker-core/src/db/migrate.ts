import type { Kysely } from "kysely";
import { migrateToLatest as migrate, platformMigrations, composeMigrations } from "@scaffold/platform-core";
import { migrations } from "./migrations/index.js";

/**
 * Brings a database up to date with the platform's and Tasker's migrations, as
 * `Scaffold.open({ modules: [taskerModule] })` does; the migrator itself lives in platform-core.
 */
export async function migrateToLatest(db: Kysely<any>): Promise<void> {
  await migrate(db, composeMigrations([{ name: "platform", migrations: platformMigrations }, { name: "tasker", migrations }]));
}
