import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

// Evidence (TASKER-37, docs/suite/evidence.md §2): structured proof of work on a task. The first
// migration registered with the `tasker/` prefix (decisions.md D7).
export const m0009_evidence: Migration = {
  async up(db: Kysely<any>) {
    await db.schema
      .createTable("evidence")
      .addColumn("id", "text", (c) => c.primaryKey())
      .addColumn("task_id", "text", (c) => c.notNull().references("tasks.id").onDelete("cascade"))
      .addColumn("title", "text", (c) => c.notNull())
      .addColumn("summary", "text")
      // current | superseded | withdrawn
      .addColumn("status", "text", (c) => c.notNull())
      .addColumn("supersedes_id", "text")
      .addColumn("withdrawn_reason", "text")
      .addColumn("withdrawn_by", "text")
      .addColumn("withdrawn_at", "text")
      .addColumn("created_by", "text", (c) => c.notNull())
      .addColumn("created_at", "text", (c) => c.notNull())
      .addColumn("updated_at", "text", (c) => c.notNull())
      .addColumn("version", "integer", (c) => c.notNull().defaultTo(1))
      .execute();
    await db.schema.createIndex("evidence_task_idx").on("evidence").columns(["task_id", "status"]).execute();

    await db.schema
      .createTable("evidence_sections")
      .addColumn("id", "text", (c) => c.primaryKey())
      .addColumn("evidence_id", "text", (c) => c.notNull().references("evidence.id").onDelete("cascade"))
      .addColumn("position", "integer", (c) => c.notNull())
      .addColumn("kind", "text", (c) => c.notNull())
      .addColumn("title", "text")
      // JSON text, validated by the kind's schema (evidence-section-kind.ts) before it is stored.
      .addColumn("body", "text", (c) => c.notNull())
      .execute();
    await db.schema.createIndex("evidence_sections_evidence_idx").on("evidence_sections").columns(["evidence_id", "position"]).execute();
  },
};
