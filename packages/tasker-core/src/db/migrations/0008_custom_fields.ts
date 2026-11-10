import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const m0008_custom_fields: Migration = {
  async up(db: Kysely<any>) {
    // Typed custom fields per space (TASKER-14). Names are unique per space case-insensitively,
    // which the service enforces (a portable unique index on lower(name) isn't available everywhere).
    await db.schema
      .createTable("custom_fields")
      .addColumn("id", "text", (c) => c.primaryKey())
      .addColumn("space_id", "text", (c) => c.notNull().references("spaces.id").onDelete("cascade"))
      .addColumn("name", "text", (c) => c.notNull())
      .addColumn("type", "text", (c) => c.notNull())
      .addColumn("options", "text")
      .addColumn("description", "text")
      .addColumn("position", "integer", (c) => c.notNull())
      .addColumn("created_at", "text", (c) => c.notNull())
      .addColumn("updated_at", "text", (c) => c.notNull())
      .addColumn("archived_at", "text")
      .execute();
    await db.schema.createIndex("custom_fields_space_idx").on("custom_fields").column("space_id").execute();

    // One normalised text value per (task, field); see TaskerService for the per-type formats.
    await db.schema
      .createTable("task_field_values")
      .addColumn("task_id", "text", (c) => c.notNull().references("tasks.id").onDelete("cascade"))
      .addColumn("field_id", "text", (c) => c.notNull().references("custom_fields.id").onDelete("cascade"))
      .addColumn("value", "text", (c) => c.notNull())
      .addPrimaryKeyConstraint("task_field_values_pk", ["task_id", "field_id"])
      .execute();
    await db.schema.createIndex("task_field_values_field_value_idx").on("task_field_values").columns(["field_id", "value"]).execute();
  },
};
