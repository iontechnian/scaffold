import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

/**
 * Roles and persona owners (TASKER-11, decisions.md D48). `api_tokens.role` holds the token's role
 * (`admin` or `member`); every token that exists before this migration becomes `admin`, so a
 * deployment keeps working unchanged. `actors.owner_id` is the human who registered an agent persona;
 * members may act only as unowned personas or their own. Both columns are nullable text (dialect-neutral).
 */
export const m0002_roles: Migration = {
  async up(db: Kysely<any>) {
    await db.schema.alterTable("api_tokens").addColumn("role", "text").execute();
    await db.updateTable("api_tokens").set({ role: "admin" }).execute();
    await db.schema.alterTable("actors").addColumn("owner_id", "text").execute();
  },
};
