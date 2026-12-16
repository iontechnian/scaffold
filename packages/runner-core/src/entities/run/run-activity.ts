import type { ActivityLogger, ActorScope, LinkRegistry } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import type { SubjectActivityPort } from "../../subject-activity.port.js";
import type { RunsTable } from "./run.table.js";

/**
 * Logs a run's entries (decisions.md D78): every run, stage and decision write, with the task's
 * `task://tsk_...` link as subject, placed in the task's history by `subjectActivity` (Tasker's) when
 * the composition passes it, and the run's id in `changes.run`. Summaries name the run as
 * "run 2 of WEB-12", so each line reads on its own in the task's history.
 */
export class RunActivity {
  constructor(
    private readonly scope: ActorScope,
    private readonly activity: ActivityLogger,
    private readonly links: LinkRegistry,
    private readonly subjectActivity: SubjectActivityPort | undefined,
  ) {}

  /** `what` gets the run's label ("run 2 of WEB-12") and returns the rest of the summary, after the actor's name. */
  async log(trx: Db, run: Pick<RunsTable, "id" | "task_id" | "attempt">, action: string, what: (label: string) => string, changes: Record<string, [unknown, unknown]> = {}) {
    const subject = `task://${run.task_id}`;
    const d = (await this.links.describe([subject], trx)).get(subject);
    const ref = d?.exists && d.readable ? d.readable.slice("task://".length) : run.task_id;
    await this.activity.log(trx, {
      ...(await this.subjectActivity?.columns(trx, subject)),
      subject,
      action,
      summary: `${this.scope.who} ${what(`run ${run.attempt} of ${ref}`)}`,
      changes: { run: [run.id, run.id], ...changes },
    });
  }
}
