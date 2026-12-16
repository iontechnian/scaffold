import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const m0001_runners: Migration = {
  async up(db: Kysely<any>) {
    // Runners (RUN-3, docs/suite/runner.md §7, decisions.md D74): one row per registered runner,
    // its name unique (stored lowercase), the actor whose token registered it, its last heartbeat.
    await db.schema
      .createTable("runners")
      .addColumn("id", "text", (c) => c.primaryKey())
      .addColumn("name", "text", (c) => c.notNull())
      .addColumn("version", "text", (c) => c.notNull())
      .addColumn("sandbox", "text")
      .addColumn("actor_id", "text", (c) => c.notNull())
      .addColumn("registered_at", "text", (c) => c.notNull())
      .addColumn("updated_at", "text", (c) => c.notNull())
      .addColumn("last_heartbeat_at", "text", (c) => c.notNull())
      .execute();
    await db.schema.createIndex("runners_name_idx").on("runners").column("name").unique().execute();
    // The spaces a runner works in (runner.md §4): keyed by runner and Tasker's space id; a space
    // may be assigned to several runners, hence the index on space_id.
    await db.schema
      .createTable("runner_spaces")
      .addColumn("runner_id", "text", (c) => c.notNull())
      .addColumn("space_id", "text", (c) => c.notNull())
      .addColumn("assigned_by", "text", (c) => c.notNull())
      .addColumn("assigned_at", "text", (c) => c.notNull())
      .addPrimaryKeyConstraint("runner_spaces_pk", ["runner_id", "space_id"])
      .execute();
    await db.schema.createIndex("runner_spaces_space_idx").on("runner_spaces").column("space_id").execute();
  },
};
