import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

// Folders (TASKER-15): an optional level between a space and its lists. Names are unique per space
// case-insensitively, which the service enforces (as for custom fields). A list with a null
// `folder_id` sits directly in its space, so existing data is unchanged.
export const m0011_folders: Migration = {
  async up(db: Kysely<any>) {
    await db.schema
      .createTable("folders")
      .addColumn("id", "text", (c) => c.primaryKey())
      .addColumn("space_id", "text", (c) => c.notNull().references("spaces.id").onDelete("cascade"))
      .addColumn("name", "text", (c) => c.notNull())
      .addColumn("description", "text")
      .addColumn("position", "integer", (c) => c.notNull())
      .addColumn("created_at", "text", (c) => c.notNull())
      .addColumn("updated_at", "text", (c) => c.notNull())
      .addColumn("archived_at", "text")
      .execute();
    await db.schema.createIndex("folders_space_idx").on("folders").column("space_id").execute();

    // `set null`, so deleting a space (which cascades to folders and lists) never trips this key.
    await db.schema.alterTable("lists").addColumn("folder_id", "text", (c) => c.references("folders.id").onDelete("set null")).execute();
    await db.schema.createIndex("lists_folder_idx").on("lists").column("folder_id").execute();
  },
};
