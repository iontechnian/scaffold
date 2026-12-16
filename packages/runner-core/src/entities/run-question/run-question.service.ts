import { ScaffoldError } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { mapLimit } from "../briefing/map-limit.js";
import type { RunDTO } from "../run/run.dto.js";
import type { RunView } from "../run/run-view.js";
import type { RunRepository } from "../run/run.repository.js";
import { resolveRunner } from "../runner/runner-ref.js";
import type { RunnerRepository } from "../runner/runner.repository.js";
import type { RunQuestionDTO } from "./run-question.dto.js";
import type { QuestionTaskerServices } from "./run-question-services.port.js";

/** How many of a task's latest comments are searched for its question. */
const RECENT_COMMENTS = 20;
/** At most this many task reads in flight. */
const READS_IN_FLIGHT = 4;
/** As released work's: every task in review of a space in one query (Tasker reads at most 5000 rows matching the status). */
const QUERY_CAP = 5000;

/**
 * A runner's open questions (docs/suite/runner.md §4 and §7, for the runner page, RUN-7). The
 * runner parks a task it needs the person for with a `question` comment and the task in review; the
 * question stays open while that parked run is the task's latest attempt (the person's answer is
 * moving the task back to To Do, after which the runner opens the next one) and the task is still in
 * a review status and not archived (a task the person finished, cancelled or archived instead has no
 * question left). Tasker is read through its services, which the adapter passes in at call time, as
 * released work's are: one query per space for its tasks in review, so parked runs whose tasks moved
 * on cost nothing, then the remaining tasks' recent comments, a few at a time. Read-only, for anyone
 * signed in.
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
    const parked = await this.rows.latestParkedOfRunner(this.db, r.id);
    if (!parked.length) return [];
    const runs = (await this.view.many(this.db, parked)).filter((run) => run.task.ref);
    const inReview = new Set<string>();
    for (const space of new Set(runs.map((run) => spaceKey(run.task.ref!)))) {
      try {
        const found = await tasker.tasks.queryTasks({ space, status: ["review"], limit: QUERY_CAP });
        for (const t of found.tasks) if (t.status_category === "review") inReview.add(t.id);
      } catch (e) {
        if (!(e instanceof ScaffoldError && e.code === "NOT_FOUND")) throw e; // a space that no longer exists
      }
    }
    const open = runs.filter((run) => inReview.has(run.task.id));
    const listed = await mapLimit(open, READS_IN_FLIGHT, (run) => this.question(tasker, run));
    return listed.filter((q): q is RunQuestionDTO => q !== null);
  }

  /** The run as an open question, with the latest `question` comment posted since it opened (an earlier attempt's isn't its question); null if the task is gone or moved on meanwhile. */
  private async question(tasker: QuestionTaskerServices, run: RunDTO): Promise<RunQuestionDTO | null> {
    let task;
    try {
      task = await tasker.tasks.getTask({ task: run.task.id, comments: `last:${RECENT_COMMENTS}`, activity: false });
    } catch (e) {
      if (e instanceof ScaffoldError && e.code === "NOT_FOUND") return null;
      throw e;
    }
    if (task.status_category !== "review") return null;
    const asked = [...task.comments].reverse().find((c) => c.kind === "question" && c.created_at >= run.opened_at);
    return {
      run,
      task: { ref: task.ref, title: task.title, status: task.status, status_category: task.status_category },
      question: asked ? { author: asked.author, body: asked.body, created_at: asked.created_at } : null,
    };
  }
}

/** The space key of a task ref, `WEB` of `WEB-12`. */
const spaceKey = (ref: string) => ref.slice(0, ref.lastIndexOf("-"));
