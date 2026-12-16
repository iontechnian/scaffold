import { ScaffoldError } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import type { RunnerSpaceRepository } from "../runner-space/runner-space.repository.js";
import type { RunnersTable } from "../runner/runner.table.js";
import type { TaskRef } from "./task-ref.js";

/**
 * Checks that a task's space is assigned to the runner opening a run for it (docs/suite/runner.md §4:
 * a runner works only in its spaces) and isn't archived (its tasks aren't released work, D77 (5)).
 */
export class RunSpaceCheck {
  constructor(private readonly spaceRows: RunnerSpaceRepository) {}

  async require(db: Db, runner: RunnersTable, task: TaskRef): Promise<void> {
    const assigned = await this.spaceRows.ofRunners(db, [runner.id]);
    if (!assigned.some((a) => a.space_id === task.spaceId)) {
      const key = task.ref.slice(0, task.ref.lastIndexOf("-"));
      throw new ScaffoldError(
        "FORBIDDEN",
        `Runner ${runner.name} doesn't work in ${key}, the space of ${task.ref}.`,
        `A runner opens runs only for tasks in its spaces (GET /api/runners/${runner.name} lists them); an admin assigns one with PUT /api/runners/${runner.name}/spaces/${key} or \`scaffold-admin runner assign ${runner.name} ${key}\`.`,
      );
    }
    if (task.spaceArchived) {
      const key = task.ref.slice(0, task.ref.lastIndexOf("-"));
      throw new ScaffoldError("CONFLICT", `${key}, the space of ${task.ref}, is archived.`, `Tasks of an archived space aren't released work (GET /api/runners/${runner.name}/work skips it); an admin unarchives the space first.`);
    }
  }
}
