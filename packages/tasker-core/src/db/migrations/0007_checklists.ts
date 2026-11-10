import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

// Checklists (TASKER-13)
export const m0007_checklists: Migration = {
  async up(db: Kysely<any>) {
    // Lightweight checklist items inside a task: one flat, ordered list per task.
    await db.schema
      .createTable("checklist_items")
      .addColumn("id", "text", (c) => c.primaryKey())
      .addColumn("task_id", "text", (c) => c.notNull().references("tasks.id").onDelete("cascade"))
      .addColumn("text", "text", (c) => c.notNull())
      .addColumn("position", "integer", (c) => c.notNull())
      .addColumn("checked", "integer", (c) => c.notNull().defaultTo(0))
      .addColumn("checked_by", "text")
      .addColumn("checked_at", "text")
      .addColumn("created_by", "text", (c) => c.notNull())
      .addColumn("created_at", "text", (c) => c.notNull())
      .addColumn("updated_at", "text", (c) => c.notNull())
      .execute();
    await db.schema.createIndex("checklist_items_task_idx").on("checklist_items").column("task_id").execute();
  },
};
