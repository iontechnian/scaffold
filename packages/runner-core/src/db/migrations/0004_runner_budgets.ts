import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const m0004_runner_budgets: Migration = {
  async up(db: Kysely<any>) {
    // The budgets a runner reports it enforces when it registers (RUN-12, decisions.md D85): per run
    // and per task, in micro-dollars as run usage is (`cost_micros`), null when it has none. Plain
    // nullable integer columns, one ALTER each (both dialects add one column per statement). A 32-bit
    // integer on Postgres holds up to about $2,147 in micro-dollars, so the shapes take at most $2,000.
    await db.schema.alterTable("runners").addColumn("run_budget_micros", "integer").execute();
    await db.schema.alterTable("runners").addColumn("task_budget_micros", "integer").execute();
  },
};
