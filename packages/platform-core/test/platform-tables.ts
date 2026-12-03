// A fake module for tests that run Scaffold.open without Tasker. It stands in for Tasker, whose
// historical 0001_initial creates the platform's tables (decisions.md D23); the platform's own
// migrations (platform/0001_activity_subject, 0002_roles, 0003_unlink_token_agents) alter them, so
// a module set must include one. It creates `activity` in full but `actors` and `api_tokens` with
// only the columns those migrations read (ids, `actors.kind`, `api_tokens.actor_id`), so
// `register: false` still applies.
import type { ScaffoldModule } from "../src/index.js";

export const platformTables: ScaffoldModule<{}> = {
  name: "tasker",
  migrations: {
    "0001_initial": {
      up: async (db) => {
        await db.schema.createTable("actors").addColumn("id", "text", (c) => c.primaryKey()).addColumn("kind", "text").execute();
        await db.schema.createTable("api_tokens").addColumn("id", "text", (c) => c.primaryKey()).addColumn("actor_id", "text").execute();
        await db.schema
          .createTable("activity")
          .addColumn("id", "text", (c) => c.primaryKey())
          .addColumn("task_id", "text")
          .addColumn("space_id", "text")
          .addColumn("actor_id", "text", (c) => c.notNull())
          .addColumn("via", "text")
          .addColumn("action", "text", (c) => c.notNull())
          .addColumn("summary", "text", (c) => c.notNull())
          .addColumn("changes", "text")
          .addColumn("created_at", "text", (c) => c.notNull())
          .execute();
      },
    },
  },
  createServices: () => ({}),
};
