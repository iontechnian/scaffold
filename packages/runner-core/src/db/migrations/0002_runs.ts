import type { CreateTableBuilder, Kysely } from "kysely";
import type { Migration } from "kysely/migration";

/** The usage columns a stage and a decision share: token counts and the cost in micro-dollars, all integers. */
const usageColumns = (t: CreateTableBuilder<string, any>) =>
  t
    .addColumn("input_tokens", "integer", (c) => c.notNull().defaultTo(0))
    .addColumn("output_tokens", "integer", (c) => c.notNull().defaultTo(0))
    .addColumn("cache_read_tokens", "integer", (c) => c.notNull().defaultTo(0))
    .addColumn("cache_write_tokens", "integer", (c) => c.notNull().defaultTo(0))
    .addColumn("cost_micros", "integer", (c) => c.notNull().defaultTo(0));

export const m0002_runs: Migration = {
  async up(db: Kysely<any>) {
    // Runs (RUN-4, docs/suite/runner.md §7, decisions.md D74, D78): one row per task attempt, linking
    // to Tasker's task by id (`task://tsk_...`) and to its runner. Attempts are numbered per task.
    await db.schema
      .createTable("runs")
      .addColumn("id", "text", (c) => c.primaryKey())
      .addColumn("task_id", "text", (c) => c.notNull())
      .addColumn("runner_id", "text", (c) => c.notNull())
      .addColumn("attempt", "integer", (c) => c.notNull())
      .addColumn("status", "text", (c) => c.notNull())
      .addColumn("pr", "text")
      .addColumn("build_session_id", "text")
      .addColumn("opened_by", "text", (c) => c.notNull())
      .addColumn("opened_at", "text", (c) => c.notNull())
      .addColumn("updated_at", "text", (c) => c.notNull())
      .addColumn("ended_at", "text")
      .execute();
    await db.schema.createIndex("runs_task_attempt_idx").on("runs").columns(["task_id", "attempt"]).unique().execute();
    // A runner's runs by status: its open runs (to resume after a restart, and for RUN-15's rule for
    // removing a runner) in one indexed query.
    await db.schema.createIndex("runs_runner_status_idx").on("runs").columns(["runner_id", "status"]).execute();

    // The stages a run went through, in order (`seq`): check, review and follow-up may repeat.
    await usageColumns(
      db.schema
        .createTable("run_stages")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("run_id", "text", (c) => c.notNull())
        .addColumn("seq", "integer", (c) => c.notNull())
        .addColumn("stage", "text", (c) => c.notNull())
        .addColumn("status", "text", (c) => c.notNull())
        .addColumn("session_id", "text")
        .addColumn("model", "text")
        .addColumn("summary", "text"),
    )
      .addColumn("started_at", "text", (c) => c.notNull())
      .addColumn("updated_at", "text", (c) => c.notNull())
      .addColumn("ended_at", "text")
      .execute();
    await db.schema.createIndex("run_stages_run_seq_idx").on("run_stages").columns(["run_id", "seq"]).unique().execute();

    // The decisions taken in a run (RUN-6): the decision point, the agent's reply and its usage.
    await usageColumns(
      db.schema
        .createTable("run_decisions")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("run_id", "text", (c) => c.notNull())
        .addColumn("point", "text", (c) => c.notNull())
        .addColumn("decision", "text", (c) => c.notNull())
        .addColumn("reason", "text", (c) => c.notNull())
        .addColumn("payload", "text")
        .addColumn("session_id", "text")
        .addColumn("model", "text"),
    )
      .addColumn("created_at", "text", (c) => c.notNull())
      .execute();
    await db.schema.createIndex("run_decisions_run_idx").on("run_decisions").columns(["run_id", "created_at"]).execute();
  },
};
