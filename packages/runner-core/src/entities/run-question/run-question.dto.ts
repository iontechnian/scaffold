import type { RunDTO } from "../run/run.dto.js";

/**
 * One of a runner's open questions (docs/suite/runner.md §4, §7): a run it parked that is still its
 * task's latest attempt, while the task waits in a review status. `GET /api/runners/:runner/questions`.
 */
export interface RunQuestionDTO {
  run: RunDTO;
  /** The task as it is now. */
  task: { ref: string; title: string; status: string; status_category: string };
  /** The task's latest `question` comment posted since the run opened, null when none is among its recent comments. */
  question: { author: string; body: string; created_at: string } | null;
}
