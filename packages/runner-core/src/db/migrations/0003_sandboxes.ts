import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const m0003_sandboxes: Migration = {
  async up(db: Kysely<any>) {
    // Sandbox definitions (RUN-9, docs/suite/runner.md §2, decisions.md D82): one row per definition,
    // its name unique (stored lowercase), its lists and settings as JSON text, `version` moved up by
    // every edit that changes something.
    await db.schema
      .createTable("sandbox_definitions")
      .addColumn("id", "text", (c) => c.primaryKey())
      .addColumn("name", "text", (c) => c.notNull())
      .addColumn("version", "integer", (c) => c.notNull())
      .addColumn("description", "text")
      .addColumn("space_ids", "text", (c) => c.notNull())
      .addColumn("repos", "text", (c) => c.notNull())
      .addColumn("image", "text")
      .addColumn("toolchain", "text", (c) => c.notNull())
      .addColumn("setup", "text", (c) => c.notNull())
      .addColumn("allowlist", "text", (c) => c.notNull())
      .addColumn("secrets", "text", (c) => c.notNull())
      .addColumn("settings", "text", (c) => c.notNull())
      .addColumn("created_by", "text", (c) => c.notNull())
      .addColumn("created_at", "text", (c) => c.notNull())
      .addColumn("updated_by", "text", (c) => c.notNull())
      .addColumn("updated_at", "text", (c) => c.notNull())
      .execute();
    await db.schema.createIndex("sandbox_definitions_name_idx").on("sandbox_definitions").column("name").unique().execute();
    // The definition version a runner reports it was made from, beside its sandbox's name (D82 (6)).
    await db.schema.alterTable("runners").addColumn("sandbox_version", "integer").execute();
  },
};
