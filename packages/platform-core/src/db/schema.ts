/**
 * The platform's tables: identity (actors, api_tokens, user_credentials, sessions) and the activity
 * log, one line each. Every module's own `DB` interface extends this one. Actors, tokens and activity
 * are still created by Tasker's historical migrations (docs/suite/platform.md §4), users and sessions
 * by `platform/0004_users`, the sign-in throttle by `platform/0005_sign_in_attempts`, the CLI's browser sign-in by `platform/0006_cli_logins`; the table interfaces live with their entity (`entities/<entity>/*.table.ts`).
 */
import type { ActivityTable } from "../entities/activity/activity.table.js";
import type { ActorsTable } from "../entities/actor/actor.table.js";
import type { CliLoginsTable } from "../entities/cli-login/cli-login.table.js";
import type { SessionsTable } from "../entities/session/session.table.js";
import type { SignInAttemptsTable } from "../entities/session/sign-in-attempt.table.js";
import type { ApiTokensTable } from "../entities/token/token.table.js";
import type { UserCredentialsTable } from "../entities/user/user.table.js";

export interface PlatformDB {
  actors: ActorsTable;
  api_tokens: ApiTokensTable;
  activity: ActivityTable;
  user_credentials: UserCredentialsTable;
  sessions: SessionsTable;
  sign_in_attempts: SignInAttemptsTable;
  cli_logins: CliLoginsTable;
}
