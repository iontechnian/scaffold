import type { Migration } from "kysely/migration";
import { m0001_activity_subject } from "./0001_activity_subject.js";

/**
 * The platform's own migrations, run after Tasker's historical ones and before every module's
 * prefixed ones (decisions.md D25). The platform tables (actors, api_tokens, activity) are still
 * created by Tasker's historical migrations, so the tasker module is always loaded (decisions.md
 * Q2/D23); these only alter them. New platform migrations are named `platform/NNNN_name`, live next
 * to this file, and get one import and one entry here. On SQLite each one runs inside the migration
 * lock's transaction, so it must not open a transaction of its own or rely on
 * `PRAGMA foreign_keys = OFF`.
 */
export const platformMigrations: Record<string, Migration> = {
  "platform/0001_activity_subject": m0001_activity_subject,
};
