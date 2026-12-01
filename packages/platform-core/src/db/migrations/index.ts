import type { Migration } from "kysely/migration";

/**
 * The platform's own migrations, run before every module's by `Scaffold.open`. Empty for now: the
 * platform tables (actors, api_tokens, activity) are still created by Tasker's historical
 * migrations, so the tasker module is always loaded (decisions.md Q2/D23). New platform migrations
 * are named `platform/NNNN_name`, live next to this file, and get one import and one entry here.
 */
export const platformMigrations: Record<string, Migration> = {};
