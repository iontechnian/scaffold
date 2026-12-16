import type { LinkRegistry } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { runDecisionDTO } from "../run-decision/run-decision.dto.js";
import type { RunDecisionRepository } from "../run-decision/run-decision.repository.js";
import { runStageDTO } from "../run-stage/run-stage.dto.js";
import type { RunStageRepository } from "../run-stage/run-stage.repository.js";
import type { RunnerRepository } from "../runner/runner.repository.js";
import { isOpenRun } from "./run-status.js";
import { sumUsage } from "./run-usage.js";
import type { RunDTO } from "./run.dto.js";
import type { RunsTable } from "./run.table.js";
import { taskRefs } from "./task-ref.js";

/**
 * Run rows to `RunDTO`s: one query each for every run's stages, decisions and runners, and their tasks
 * described through the `task://` resolver in one batch, so runner-core never reads Tasker's tables.
 */
export class RunView {
  constructor(
    private readonly stageRows: RunStageRepository,
    private readonly decisionRows: RunDecisionRepository,
    private readonly runnerRows: RunnerRepository,
    private readonly links: LinkRegistry,
  ) {}

  async one(db: Db, row: RunsTable): Promise<RunDTO> {
    return (await this.many(db, [row]))[0]!;
  }

  async many(db: Db, rows: readonly RunsTable[]): Promise<RunDTO[]> {
    if (!rows.length) return [];
    const runIds = rows.map((r) => r.id);
    const [stages, decisions, runners, tasks] = [
      await this.stageRows.ofRuns(db, runIds),
      await this.decisionRows.ofRuns(db, runIds),
      await this.runnerRows.find(db, [...new Set(rows.map((r) => r.runner_id))], []),
      await taskRefs(this.links, db, rows.map((r) => r.task_id)),
    ];
    const runnerById = new Map(runners.map((r) => [r.id, r]));
    return rows.map((row) => {
      const own = stages.filter((s) => s.run_id === row.id);
      const taken = decisions.filter((d) => d.run_id === row.id);
      const task = tasks.get(row.task_id);
      const runner = runnerById.get(row.runner_id);
      const runnerName = runner?.name ?? row.runner_id;
      return {
        id: row.id,
        task: { id: row.task_id, ref: task?.ref ?? null, title: task?.title ?? null, link: `task://${task?.ref ?? row.task_id}` },
        runner: { id: row.runner_id, name: runnerName, link: `runner://${runnerName}` },
        attempt: row.attempt,
        status: row.status,
        open: isOpenRun(row.status),
        pr: row.pr,
        build_session_id: row.build_session_id,
        opened_by: row.opened_by,
        opened_at: row.opened_at,
        updated_at: row.updated_at,
        ended_at: row.ended_at,
        usage: sumUsage([...own, ...taken]),
        stages: own.map(runStageDTO),
        decisions: taken.map(runDecisionDTO),
      };
    });
  }
}
