import type { Migration } from "kysely/migration";

/**
 * The platform's own migrations, run after Tasker's historical ones and before every module's
 * prefixed ones (decisions.md D25). Empty for now: the
 * platform tables (actors, api_tokens, activity) are still created by Tasker's historical
 * migrations, so the tasker module is always loaded (decisions.md Q2/D23). New platform migrations
 * are named `platform/NNNN_name`, live next to this file, and get one import and one entry here.
 *
 * Each migration runs inside its pass's transaction (decisions.md D29): it can't call
 * `db.transaction()`, and on SQLite `PRAGMA foreign_keys = OFF` is ignored. So never rebuild (drop
 * and re-create) a table other tables reference; on SQLite the drop cascades through their
 * `ON DELETE CASCADE` keys. Use `ALTER TABLE ... ADD / RENAME / DROP COLUMN` or a new table.
 */
export const platformMigrations: Record<string, Migration> = {};
