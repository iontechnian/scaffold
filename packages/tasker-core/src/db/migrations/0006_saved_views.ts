import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const m0006_saved_views: Migration = {
  async up(db: Kysely<any>) {
    // Named, shared task filters (TASKER-6). `scope` is "*" (instance-wide) or a space id, like
    // playbooks, so the unique constraint stays portable. Filters are JSON text, stored as given
    // (names, not ids; "me" unresolved) and validated against queryTasksShape in the service.
    // Case-insensitive name uniqueness is enforced in the service; this is the exact-match backstop.
    await db.schema
      .createTable("saved_views")
      .addColumn("id", "text", (c) => c.primaryKey())
      .addColumn("name", "text", (c) => c.notNull())
      .addColumn("scope", "text", (c) => c.notNull())
      .addColumn("filters", "text", (c) => c.notNull())
      .addColumn("position", "integer", (c) => c.notNull())
      .addColumn("created_by", "text", (c) => c.notNull())
      .addColumn("created_at", "text", (c) => c.notNull())
      .addColumn("updated_at", "text", (c) => c.notNull())
      .addUniqueConstraint("saved_views_scope_name_uq", ["scope", "name"])
      .execute();
  },
};
