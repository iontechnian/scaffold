import type { AssetPort } from "./entities/evidence/asset.port.js";
import type { TaskDetailEnricher, TaskSummaryEnricher } from "./entities/task/task-extensions.js";

/**
 * What Tasker takes from other modules (docs/suite/platform.md §3), supplied by the composition with
 * `withNeeds(taskerModule, { ... })`. Everything is optional, so `taskerModule` can be loaded bare
 * (`TaskerService`, tests). Contributions run after Tasker's own extensions.
 */
export interface TaskerNeeds {
  /** Fields other modules add to task summaries (Docs: `attachment_count`). */
  summaryEnrichers?: readonly TaskSummaryEnricher[];
  /** Fields other modules add to get_task (Docs: `attachments`). */
  detailEnrichers?: readonly TaskDetailEnricher[];
  /**
   * Checks and describes `asset://` links (Docs: `DocsAssetPort`), for evidence sections that show
   * screenshots or logs. Without it, evidence can't reference assets.
   */
  assets?: AssetPort;
}
