import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const m0012_custom_prompts: Migration = {
  async up(db: Kysely<any>) {
    // User-defined MCP prompts (TASKER-21), instance-wide. `arguments` is JSON text:
    // [{ name, description, required }].
    await db.schema
      .createTable("custom_prompts")
      .addColumn("id", "text", (c) => c.primaryKey())
      .addColumn("name", "text", (c) => c.notNull())
      .addColumn("title", "text")
      .addColumn("description", "text")
      .addColumn("arguments", "text", (c) => c.notNull())
      .addColumn("body", "text", (c) => c.notNull())
      .addColumn("updated_by", "text", (c) => c.notNull())
      .addColumn("updated_at", "text", (c) => c.notNull())
      .addUniqueConstraint("custom_prompts_name_uq", ["name"])
      .execute();
  },
};
