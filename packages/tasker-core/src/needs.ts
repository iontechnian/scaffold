import type { AssetPort } from "./entities/evidence/asset.port.js";
import type { ProcessSettingDefinition } from "./entities/playbook/process-setting-definition.js";
import type { SpaceDtoPart, SpaceUnarchiveHook } from "./entities/space/space-extensions.js";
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
  /**
   * Parts other modules add to SpaceDTO, so get_overview and `space://KEY` show them (GitHub:
   * `SpaceRepoPart`, the space's repo as `github`). Run after Tasker's own parts.
   */
  spaceParts?: readonly SpaceDtoPart[];
  /**
   * Process settings other modules define (GitHub: `pr_opened_moves_to_review`,
   * `pr_merged_moves_to_done`, decisions.md D67). They resolve, show in `process` and Space
   * settings, and are set (human admins only) exactly like Tasker's own, after them.
   */
  processSettings?: readonly ProcessSettingDefinition[];
  /** Run when a space is unarchived, in its transaction (GitHub: `RelistOnUnarchive`, GH-19). */
  spaceUnarchiveHooks?: readonly SpaceUnarchiveHook[];
}
