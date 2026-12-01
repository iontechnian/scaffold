/**
 * The platform's tables: identity (actors, api_tokens) and the activity log, one line each. Every
 * module's own `DB` interface extends this one. The tables are still created by Tasker's
 * historical migrations (docs/suite/platform.md §4); the table interfaces live with their entity
 * (`entities/<entity>/*.table.ts`).
 */
import type { ActivityTable } from "../entities/activity/activity.table.js";
import type { ActorsTable } from "../entities/actor/actor.table.js";
import type { ApiTokensTable } from "../entities/token/token.table.js";

export interface PlatformDB {
  actors: ActorsTable;
  api_tokens: ApiTokensTable;
  activity: ActivityTable;
}
