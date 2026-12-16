import { ScaffoldError } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import type { RunView } from "../run/run-view.js";
import type { RunRepository } from "../run/run.repository.js";
import { resolveRunner } from "../runner/runner-ref.js";
import type { RunnerRepository } from "../runner/runner.repository.js";
import type { RunQuestionDTO } from "./run-question.dto.js";
import type { QuestionTaskerServices } from "./run-question-services.port.js";

/** How many of a task's latest comments are searched for its question. */
const RECENT_COMMENTS = 20;

/**
 * A runner's open questions (docs/suite/runner.md §4 and §7, for the runner page, RUN-7). The
 * runner parks a task it needs the person for with a `question` comment and the task in review; the
 * question stays open while that parked run is the task's latest attempt (the person's answer is
 * moving the task back to To Do, after which the runner opens the next one) and the task is still in
 * a review status (a task the person finished or cancelled instead has no question left). The tasks
 * are read through Tasker's services, which the adapter passes in at call time, as released work's
 * are. Read-only, for anyone signed in.
 */
export class RunQuestionService {
  constructor(
    private readonly db: Db,
    private readonly runners: RunnerRepository,
    private readonly rows: RunRepository,
    private readonly view: RunView,
  ) {}

  async list(tasker: QuestionTaskerServices, runner: string): Promise<RunQuestionDTO[]> {
    const r = await resolveRunner(this.runners, this.db, runner);
    const runs = await this.view.many(this.db, await this.rows.latestParkedOfRunner(this.db, r.id));
    const out: RunQuestionDTO[] = [];
    for (const run of runs) {
      if (!run.task.ref) continue; // the task was deleted
      let task;
      try {
        task = await tasker.tasks.getTask({ task: run.task.id, comments: `last:${RECENT_COMMENTS}`, activity: false });
      } catch (e) {
        if (e instanceof ScaffoldError && e.code === "NOT_FOUND") continue;
        throw e;
      }
      if (task.status_category !== "review") continue;
      const asked = [...task.comments].reverse().find((c) => c.kind === "question");
      out.push({
        run,
        task: { ref: task.ref, title: task.title, status: task.status, status_category: task.status_category },
        question: asked ? { author: asked.author, body: asked.body, created_at: asked.created_at } : null,
      });
    }
    return out;
  }
}
