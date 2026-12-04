import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

// Milestones (SCAFF-3): a list may be marked as a milestone, with an optional due date. `milestone` is
// 0/1 (dialect-neutral boolean), `due_at` an ISO timestamp as text. Existing lists stay plain lists.
export const m0013_list_milestones: Migration = {
  async up(db: Kysely<any>) {
    await db.schema.alterTable("lists").addColumn("milestone", "integer", (c) => c.notNull().defaultTo(0)).execute();
    await db.schema.alterTable("lists").addColumn("due_at", "text").execute();
  },
};
