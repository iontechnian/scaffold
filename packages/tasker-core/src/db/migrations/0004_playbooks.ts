import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const m0004_playbooks: Migration = {
  async up(db: Kysely<any>) {
    // User-editable process text for MCP prompts. `scope` is "*" (instance-wide) or a space id;
    // a non-null scope (instead of a nullable space_id) keeps the unique constraint portable,
    // since NULLs never collide in unique indexes.
    await db.schema
      .createTable("playbooks")
      .addColumn("id", "text", (c) => c.primaryKey())
      .addColumn("name", "text", (c) => c.notNull())
      .addColumn("scope", "text", (c) => c.notNull())
      .addColumn("body", "text", (c) => c.notNull())
      .addColumn("updated_by", "text", (c) => c.notNull())
      .addColumn("updated_at", "text", (c) => c.notNull())
      .addUniqueConstraint("playbooks_name_scope_uq", ["name", "scope"])
      .execute();
  },
};
