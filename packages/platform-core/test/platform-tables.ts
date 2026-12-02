// A fake module for tests that run Scaffold.open without Tasker. It stands in for Tasker, whose
// historical 0001_initial creates the platform's tables (decisions.md D23); the platform's own
// migrations (platform/0001_activity_subject) alter them, so a module set must include one. It only
// creates `activity`, so `register: false` still applies.
import type { ScaffoldModule } from "../src/index.js";

export const platformTables: ScaffoldModule<{}> = {
  name: "tasker",
  migrations: {
    "0001_initial": {
      up: (db) =>
        db.schema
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
          .execute(),
    },
  },
  createServices: () => ({}),
};
