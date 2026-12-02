import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const m0005_attachments: Migration = {
  async up(db: Kysely<any>) {
    // Attachments (DOCS-7, docs/suite/docs.md §7): a doc or asset linked to a subject (a task for
    // now). Both ends are links in their stable form (`task://tsk_...`, `doc://arch/doc_...`,
    // `asset://ast_...`), with no foreign keys, since the subject belongs to another module.
    // The unique index also serves "a subject's attachments" (its leading column); the target
    // index serves "where is this doc or asset attached".
    await db.schema
      .createTable("attachments")
      .addColumn("id", "text", (c) => c.primaryKey())
      .addColumn("subject", "text", (c) => c.notNull())
      .addColumn("target", "text", (c) => c.notNull())
      .addColumn("note", "text")
      .addColumn("position", "integer", (c) => c.notNull())
      .addColumn("created_by", "text", (c) => c.notNull())
      .addColumn("created_at", "text", (c) => c.notNull())
      .execute();
    await db.schema.createIndex("attachments_subject_target_idx").on("attachments").columns(["subject", "target"]).unique().execute();
    await db.schema.createIndex("attachments_target_idx").on("attachments").column("target").execute();
  },
};
