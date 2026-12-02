import type { TaskDetailEnricher, TaskSummaryEnricher } from "./entities/task/task-extensions.js";

/**
 * What Tasker takes from other modules (docs/suite/platform.md §3), supplied by the composition with
 * `withNeeds(taskerModule, { ... })`. Everything is optional, so `taskerModule` can be loaded bare
 * (the stdio MCP server, `TaskerService`, tests). Contributions run after Tasker's own extensions.
 */
export interface TaskerNeeds {
  /** Fields other modules add to task summaries (Docs: `attachment_count`). */
  summaryEnrichers?: readonly TaskSummaryEnricher[];
  /** Fields other modules add to get_task (Docs: `attachments`). */
  detailEnrichers?: readonly TaskDetailEnricher[];
}
