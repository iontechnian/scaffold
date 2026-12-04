import type { Migration } from "kysely/migration";
import { m0001_initial } from "./0001_initial.js";
import { m0002_agent_identities } from "./0002_agent_identities.js";
import { m0003_api_tokens } from "./0003_api_tokens.js";
import { m0004_playbooks } from "./0004_playbooks.js";
import { m0005_status_descriptions } from "./0005_status_descriptions.js";
import { m0006_saved_views } from "./0006_saved_views.js";
import { m0007_checklists } from "./0007_checklists.js";
import { m0008_custom_fields } from "./0008_custom_fields.js";
import { m0009_evidence } from "./0009_evidence.js";
import { m0010_process_settings } from "./0010_process_settings.js";
import { m0011_folders } from "./0011_folders.js";
import { m0012_custom_prompts } from "./0012_custom_prompts.js";
import { m0013_list_milestones } from "./0013_list_milestones.js";

/**
 * Every migration, keyed by the name the database records, so a name never changes. Migrations
 * live in code (not loose SQL files) so they ship inside the build and run identically on every
 * dialect; only use portable column types. Never edit a merged migration.
 *
 * `0001_initial` to `0008_custom_fields` keep their historical, unprefixed names (renaming them
 * would make Kysely report the database as corrupted). Every new migration is prefixed with the
 * module's name, because platform-core's migrator runs the union of every module's migrations in
 * one table (docs/suite/platform.md §4): create `NNNN_name.ts` next to this file and register it
 * as `"tasker/NNNN_name"` (e.g. `"tasker/0009_evidence"`), with one import and one entry here.
 *
 * Each migration runs inside its pass's transaction (decisions.md D29): it can't call
 * `db.transaction()`, and on SQLite `PRAGMA foreign_keys = OFF` is ignored. So never rebuild (drop
 * and re-create) a table other tables reference; on SQLite the drop cascades through their
 * `ON DELETE CASCADE` keys. Use `ALTER TABLE ... ADD / RENAME / DROP COLUMN` or a new table.
 */
export const migrations: Record<string, Migration> = {
  "0001_initial": m0001_initial,
  "0002_agent_identities": m0002_agent_identities,
  "0003_api_tokens": m0003_api_tokens,
  "0004_playbooks": m0004_playbooks,
  "0005_status_descriptions": m0005_status_descriptions,
  "0006_saved_views": m0006_saved_views,
  "0007_checklists": m0007_checklists,
  "0008_custom_fields": m0008_custom_fields,
  "tasker/0009_evidence": m0009_evidence,
  "tasker/0010_process_settings": m0010_process_settings,
  "tasker/0011_folders": m0011_folders,
  "tasker/0012_custom_prompts": m0012_custom_prompts,
  "tasker/0013_list_milestones": m0013_list_milestones,
};
