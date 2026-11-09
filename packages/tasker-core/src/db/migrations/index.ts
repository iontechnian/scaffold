import type { Migration } from "kysely/migration";
import { m0001_initial } from "./0001_initial.js";
import { m0002_agent_identities } from "./0002_agent_identities.js";
import { m0003_api_tokens } from "./0003_api_tokens.js";
import { m0004_playbooks } from "./0004_playbooks.js";
import { m0005_status_descriptions } from "./0005_status_descriptions.js";
import { m0006_saved_views } from "./0006_saved_views.js";
import { m0007_checklists } from "./0007_checklists.js";
import { m0008_custom_fields } from "./0008_custom_fields.js";

/**
 * Every migration, keyed by the name the database records, so a name never changes. Migrations
 * live in code (not loose SQL files) so they ship inside the build and run identically on every
 * dialect; only use portable column types. Never edit a merged migration. To add one, create
 * `NNNN_name.ts` next to this file, then add one import and one entry here.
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
};
