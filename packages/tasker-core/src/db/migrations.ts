import type { Kysely } from "kysely";
import { Migrator, type Migration, type MigrationProvider } from "kysely/migration";

/**
 * Migrations live in code (not loose files) so they ship inside the build and run
 * identically on every dialect. Only use portable column types here.
 */
const migrations: Record<string, Migration> = {
  "0001_initial": {
    async up(db: Kysely<any>) {
      await db.schema
        .createTable("actors")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("kind", "text", (c) => c.notNull())
        .addColumn("display_name", "text")
        .addColumn("created_at", "text", (c) => c.notNull())
        .addColumn("last_seen_at", "text")
        .execute();

      await db.schema
        .createTable("spaces")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("key", "text", (c) => c.notNull().unique())
        .addColumn("name", "text", (c) => c.notNull())
        .addColumn("description", "text")
        .addColumn("next_task_number", "integer", (c) => c.notNull().defaultTo(1))
        .addColumn("created_at", "text", (c) => c.notNull())
        .addColumn("updated_at", "text", (c) => c.notNull())
        .addColumn("archived_at", "text")
        .execute();

      await db.schema
        .createTable("statuses")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("space_id", "text", (c) => c.notNull().references("spaces.id").onDelete("cascade"))
        .addColumn("name", "text", (c) => c.notNull())
        .addColumn("category", "text", (c) => c.notNull())
        .addColumn("color", "text")
        .addColumn("position", "integer", (c) => c.notNull())
        .addUniqueConstraint("statuses_space_name_uq", ["space_id", "name"])
        .execute();

      await db.schema
        .createTable("lists")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("space_id", "text", (c) => c.notNull().references("spaces.id").onDelete("cascade"))
        .addColumn("name", "text", (c) => c.notNull())
        .addColumn("description", "text")
        .addColumn("position", "integer", (c) => c.notNull())
        .addColumn("created_at", "text", (c) => c.notNull())
        .addColumn("updated_at", "text", (c) => c.notNull())
        .addColumn("archived_at", "text")
        .execute();

      await db.schema
        .createTable("tasks")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("space_id", "text", (c) => c.notNull().references("spaces.id").onDelete("cascade"))
        .addColumn("list_id", "text", (c) => c.notNull().references("lists.id"))
        .addColumn("parent_id", "text", (c) => c.references("tasks.id"))
        .addColumn("number", "integer", (c) => c.notNull())
        .addColumn("title", "text", (c) => c.notNull())
        .addColumn("description", "text")
        .addColumn("status_id", "text", (c) => c.notNull().references("statuses.id"))
        .addColumn("priority", "integer")
        .addColumn("due_at", "text")
        .addColumn("start_at", "text")
        .addColumn("estimate_minutes", "integer")
        .addColumn("position", "integer", (c) => c.notNull().defaultTo(0))
        .addColumn("metadata", "text")
        .addColumn("lease_owner", "text")
        .addColumn("lease_expires_at", "text")
        .addColumn("created_by", "text", (c) => c.notNull())
        .addColumn("created_at", "text", (c) => c.notNull())
        .addColumn("updated_at", "text", (c) => c.notNull())
        .addColumn("completed_at", "text")
        .addColumn("archived_at", "text")
        .addColumn("version", "integer", (c) => c.notNull().defaultTo(1))
        .addUniqueConstraint("tasks_space_number_uq", ["space_id", "number"])
        .execute();
      await db.schema.createIndex("tasks_list_idx").on("tasks").column("list_id").execute();
      await db.schema.createIndex("tasks_parent_idx").on("tasks").column("parent_id").execute();
      await db.schema.createIndex("tasks_status_idx").on("tasks").column("status_id").execute();

      await db.schema
        .createTable("task_assignees")
        .addColumn("task_id", "text", (c) => c.notNull().references("tasks.id").onDelete("cascade"))
        .addColumn("actor_id", "text", (c) => c.notNull().references("actors.id"))
        .addColumn("assigned_at", "text", (c) => c.notNull())
        .addPrimaryKeyConstraint("task_assignees_pk", ["task_id", "actor_id"])
        .execute();
      await db.schema.createIndex("task_assignees_actor_idx").on("task_assignees").column("actor_id").execute();

      await db.schema
        .createTable("task_tags")
        .addColumn("task_id", "text", (c) => c.notNull().references("tasks.id").onDelete("cascade"))
        .addColumn("tag", "text", (c) => c.notNull())
        .addPrimaryKeyConstraint("task_tags_pk", ["task_id", "tag"])
        .execute();
      await db.schema.createIndex("task_tags_tag_idx").on("task_tags").column("tag").execute();

      await db.schema
        .createTable("task_dependencies")
        .addColumn("task_id", "text", (c) => c.notNull().references("tasks.id").onDelete("cascade"))
        .addColumn("depends_on_id", "text", (c) => c.notNull().references("tasks.id").onDelete("cascade"))
        .addColumn("created_at", "text", (c) => c.notNull())
        .addPrimaryKeyConstraint("task_dependencies_pk", ["task_id", "depends_on_id"])
        .execute();

      await db.schema
        .createTable("comments")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("task_id", "text", (c) => c.notNull().references("tasks.id").onDelete("cascade"))
        .addColumn("author_id", "text", (c) => c.notNull().references("actors.id"))
        .addColumn("kind", "text", (c) => c.notNull())
        .addColumn("body", "text", (c) => c.notNull())
        .addColumn("created_at", "text", (c) => c.notNull())
        .addColumn("updated_at", "text", (c) => c.notNull())
        .execute();
      await db.schema.createIndex("comments_task_idx").on("comments").column("task_id").execute();

      await db.schema
        .createTable("activity")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("task_id", "text")
        .addColumn("space_id", "text")
        .addColumn("actor_id", "text", (c) => c.notNull())
        .addColumn("action", "text", (c) => c.notNull())
        .addColumn("summary", "text", (c) => c.notNull())
        .addColumn("changes", "text")
        .addColumn("created_at", "text", (c) => c.notNull())
        .execute();
      await db.schema.createIndex("activity_task_idx").on("activity").column("task_id").execute();
      await db.schema.createIndex("activity_space_idx").on("activity").column("space_id").execute();
    },
  },
  "0002_agent_identities": {
    async up(db: Kysely<any>) {
      // Agent personas (e.g. "reviewer" / "Reviewer") with a role description, and a `via`
      // column recording which connection actually performed an action on a persona's behalf.
      await db.schema.alterTable("actors").addColumn("description", "text").execute();
      await db.schema.alterTable("activity").addColumn("via", "text").execute();
      await db.schema.alterTable("comments").addColumn("via", "text").execute();
    },
  },
  "0003_api_tokens": {
    async up(db: Kysely<any>) {
      // Bearer tokens for network deployments (Docker): each token authenticates as one actor.
      await db.schema
        .createTable("api_tokens")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("actor_id", "text", (c) => c.notNull().references("actors.id").onDelete("cascade"))
        .addColumn("label", "text")
        .addColumn("token_hash", "text", (c) => c.notNull().unique())
        .addColumn("created_at", "text", (c) => c.notNull())
        .addColumn("last_used_at", "text")
        .addColumn("revoked_at", "text")
        .execute();
      await db.schema.createIndex("api_tokens_actor_idx").on("api_tokens").column("actor_id").execute();
    },
  },
  "0004_playbooks": {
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
  },
  "0006_saved_views": {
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
  },
  // Checklists (TASKER-13)
  "0007_checklists": {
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
  },
  "0008_custom_fields": {
    async up(db: Kysely<any>) {
      // Typed custom fields per space (TASKER-14). Names are unique per space case-insensitively,
      // which the service enforces (a portable unique index on lower(name) isn't available everywhere).
      await db.schema
        .createTable("custom_fields")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("space_id", "text", (c) => c.notNull().references("spaces.id").onDelete("cascade"))
        .addColumn("name", "text", (c) => c.notNull())
        .addColumn("type", "text", (c) => c.notNull())
        .addColumn("options", "text")
        .addColumn("description", "text")
        .addColumn("position", "integer", (c) => c.notNull())
        .addColumn("created_at", "text", (c) => c.notNull())
        .addColumn("updated_at", "text", (c) => c.notNull())
        .addColumn("archived_at", "text")
        .execute();
      await db.schema.createIndex("custom_fields_space_idx").on("custom_fields").column("space_id").execute();

      // One normalised text value per (task, field); see TaskerService for the per-type formats.
      await db.schema
        .createTable("task_field_values")
        .addColumn("task_id", "text", (c) => c.notNull().references("tasks.id").onDelete("cascade"))
        .addColumn("field_id", "text", (c) => c.notNull().references("custom_fields.id").onDelete("cascade"))
        .addColumn("value", "text", (c) => c.notNull())
        .addPrimaryKeyConstraint("task_field_values_pk", ["task_id", "field_id"])
        .execute();
      await db.schema.createIndex("task_field_values_field_value_idx").on("task_field_values").columns(["field_id", "value"]).execute();
    },
  },
  "0005_status_descriptions": {
    async up(db: Kysely<any>) {
      // TASKER-5: a free-text description per status, so agents know what a status is for
      // (spaces already have one).
      await db.schema.alterTable("statuses").addColumn("description", "text").execute();
    },
  },
};

const provider: MigrationProvider = {
  async getMigrations() {
    return migrations;
  },
};

export async function migrateToLatest(db: Kysely<any>): Promise<void> {
  const migrator = new Migrator({
    db,
    provider,
    migrationTableName: "tasker_migrations",
    migrationLockTableName: "tasker_migrations_lock",
    allowUnorderedMigrations: true,
  });
  const { error, results } = await migrator.migrateToLatest();
  const failed = results?.find((r) => r.status === "Error");
  if (error || failed) {
    throw new Error(`Database migration failed${failed ? ` at ${failed.migrationName}` : ""}: ${String(error)}`);
  }
}
