import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const m0010_process_settings: Migration = {
  async up(db: Kysely<any>) {
    // Switchable process settings (e.g. evidence_required_for_review, TASKER-38), next to the
    // playbooks' text: `scope` is "*" (instance-wide) or a space id, as in `playbooks`.
    await db.schema
      .createTable("process_settings")
      .addColumn("id", "text", (c) => c.primaryKey())
      .addColumn("name", "text", (c) => c.notNull())
      .addColumn("scope", "text", (c) => c.notNull())
      .addColumn("value", "text", (c) => c.notNull())
      .addColumn("updated_by", "text", (c) => c.notNull())
      .addColumn("updated_at", "text", (c) => c.notNull())
      .addUniqueConstraint("process_settings_name_scope_uq", ["name", "scope"])
      .execute();
  },
};
