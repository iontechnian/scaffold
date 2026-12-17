import type { Db } from "../../shared/db.js";
import type { UsageRow } from "./usage-row.js";

/** `in` lists are read in chunks of this many, well inside both dialects' parameter limits. */
const CHUNK = 500;

const chunks = <T>(xs: readonly T[]): T[][] => Array.from({ length: Math.ceil(xs.length / CHUNK) }, (_, i) => xs.slice(i * CHUNK, (i + 1) * CHUNK));

/** Stage and decision usage rows, with their run's runner and task. Read-only; every method takes the executor. */
export class UsageRepository {
  /** Every row that reported at or after `since`, and every other row of those rows' sessions (to know what they had spent before). */
  async since(db: Db, since: string): Promise<UsageRow[]> {
    const recent = [...(await this.stages(db, { since })), ...(await this.decisions(db, { since }))];
    const sessions = [...new Set(recent.map((r) => r.session_id).filter((s): s is string => s !== null))];
    const seen = new Set(recent.map((r) => r.id));
    const earlier: UsageRow[] = [];
    for (const part of chunks(sessions)) {
      for (const r of [...(await this.stages(db, { sessions: part })), ...(await this.decisions(db, { sessions: part }))]) {
        if (!seen.has(r.id)) earlier.push(r);
      }
    }
    return [...recent, ...earlier];
  }

  /** The ids of every run of these tasks, with their task. */
  async runsOfTasks(db: Db, taskIds: readonly string[]): Promise<{ id: string; task_id: string }[]> {
    const out: { id: string; task_id: string }[] = [];
    for (const part of chunks(taskIds)) out.push(...(await db.selectFrom("runs").select(["id", "task_id"]).where("task_id", "in", part).execute()));
    return out;
  }

  /** Every row of these runs. */
  async ofRuns(db: Db, runIds: readonly string[]): Promise<UsageRow[]> {
    const out: UsageRow[] = [];
    for (const part of chunks(runIds)) out.push(...(await this.stages(db, { runs: part })), ...(await this.decisions(db, { runs: part })));
    return out;
  }

  private stages(db: Db, filter: Filter): Promise<UsageRow[]> {
    let q = db
      .selectFrom("run_stages")
      .innerJoin("runs", "runs.id", "run_stages.run_id")
      .select(["run_stages.id", "run_stages.run_id", "runs.runner_id", "runs.task_id", "run_stages.session_id", "run_stages.updated_at as at"])
      .select(["run_stages.input_tokens", "run_stages.output_tokens", "run_stages.cache_read_tokens", "run_stages.cache_write_tokens", "run_stages.cost_micros"]);
    if ("since" in filter) q = q.where("run_stages.updated_at", ">=", filter.since);
    else if ("sessions" in filter) q = q.where("run_stages.session_id", "in", filter.sessions);
    else q = q.where("run_stages.run_id", "in", filter.runs);
    return q.execute();
  }

  private decisions(db: Db, filter: Filter): Promise<UsageRow[]> {
    let q = db
      .selectFrom("run_decisions")
      .innerJoin("runs", "runs.id", "run_decisions.run_id")
      .select(["run_decisions.id", "run_decisions.run_id", "runs.runner_id", "runs.task_id", "run_decisions.session_id", "run_decisions.created_at as at"])
      .select(["run_decisions.input_tokens", "run_decisions.output_tokens", "run_decisions.cache_read_tokens", "run_decisions.cache_write_tokens", "run_decisions.cost_micros"]);
    if ("since" in filter) q = q.where("run_decisions.created_at", ">=", filter.since);
    else if ("sessions" in filter) q = q.where("run_decisions.session_id", "in", filter.sessions);
    else q = q.where("run_decisions.run_id", "in", filter.runs);
    return q.execute();
  }
}

/** Which rows a read takes: those that reported since a time, those of some sessions, or those of some runs. */
type Filter = { since: string } | { sessions: string[] } | { runs: string[] };
