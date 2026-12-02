import type { Db as PlatformDb } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { attachmentViews } from "./attachment-view.js";
import type { AttachmentView } from "./attachment.dto.js";
import { AttachmentRepository } from "./attachment.repository.js";

/** A task's stable link, the subject its attachments are stored under (platform.md §5). */
const taskLink = (taskId: string) => `task://${taskId}`;

/**
 * How attachments take part in Tasker's task reads (docs/suite/docs.md §7). These classes match
 * Tasker's `TaskDetailEnricher` and `TaskSummaryEnricher` structurally, like `DocsAssetPort`
 * (decisions.md D36, D38): docs-core doesn't import tasker-core, and the server's composition
 * (`scaffold-server/src/modules.ts`) passes them in with `withNeeds(taskerModule, { ... })`, which is
 * where the compiler checks that they fit. Stateless, so one instance serves every scope.
 */

/** get_task lists the task's attachments (`attachments`, empty when it has none). */
export class AttachmentDetail {
  private readonly attachments = new AttachmentRepository();

  async detail(db: PlatformDb<any>, row: { id: string }): Promise<{ attachments: AttachmentView[] }> {
    return { attachments: await attachmentViews(db, await this.attachments.forSubject(db as Db, taskLink(row.id))) };
  }
}

/** Task summaries (query_tasks, boards) get `attachment_count` when the task has attachments. */
export class AttachmentSummary {
  private readonly attachments = new AttachmentRepository();

  async summaries(db: PlatformDb<any>, taskIds: string[]): Promise<Map<string, { attachment_count: number }>> {
    const counts = await this.attachments.counts(db, taskIds.map(taskLink));
    const out = new Map<string, { attachment_count: number }>();
    for (const id of taskIds) {
      const n = counts.get(taskLink(id));
      if (n) out.set(id, { attachment_count: n });
    }
    return out;
  }
}
