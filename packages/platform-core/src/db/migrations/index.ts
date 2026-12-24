import type { Migration } from "kysely/migration";
import { m0001_activity_subject } from "./0001_activity_subject.js";
import { m0002_roles } from "./0002_roles.js";
import { m0003_unlink_token_agents } from "./0003_unlink_token_agents.js";
import { m0004_users } from "./0004_users.js";
import { m0005_sign_in_attempts } from "./0005_sign_in_attempts.js";
import { m0006_cli_logins } from "./0006_cli_logins.js";

/**
 * The platform's own migrations, run after Tasker's historical ones and before every module's
 * prefixed ones (decisions.md D25). The platform tables (actors, api_tokens, activity) are still
 * created by Tasker's historical migrations, so the tasker module is always loaded (decisions.md
 * Q2/D23); these alter them, and add the platform's newer tables (users and sessions, 0004; the sign-in throttle, 0005; the CLI's browser sign-in, 0006). New platform migrations are named `platform/NNNN_name`, live next
 * to this file, and get one import and one entry here.
 *
 * Each migration runs inside its pass's transaction (decisions.md D29): it can't call
 * `db.transaction()`. Don't rebuild (drop and re-create) a table other tables reference; use
 * `ALTER TABLE ... ADD / RENAME / DROP COLUMN` or a new table.
 */
export const platformMigrations: Record<string, Migration> = {
  "platform/0001_activity_subject": m0001_activity_subject,
  "platform/0002_roles": m0002_roles,
  "platform/0003_unlink_token_agents": m0003_unlink_token_agents,
  "platform/0004_users": m0004_users,
  "platform/0005_sign_in_attempts": m0005_sign_in_attempts,
  "platform/0006_cli_logins": m0006_cli_logins,
};
