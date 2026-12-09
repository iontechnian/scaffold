import type { Db as PlatformDb } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { automationState } from "../automation/automation-state.js";
import { taskPullRequestView } from "./pull-request-view.js";
import type { PrSummaryView, TaskPullRequestView } from "./pull-request.dto.js";
import { PullRequestRepository, type LiveLinkRow } from "./pull-request.repository.js";

/**
 * How pull requests take part in Tasker's task reads (docs/suite/github.md §5, decisions.md D65).
 * These classes match Tasker's `TaskDetailEnricher` and `TaskSummaryEnricher` structurally, like Docs'
 * `AttachmentDetail` (D38): github-core doesn't import tasker-core, and the server's composition
 * (`scaffold-server/src/modules.ts`) passes them in as `TaskerNeeds`, where the compiler checks that
 * they fit. Only live links count. Stateless, so one instance serves every scope.
 */

/** get_task's `pull_requests`, in PR number order; absent when the task has no live link. */
export class PullRequestDetail {
  private readonly rows = new PullRequestRepository();

  async detail(db: PlatformDb<any>, row: { id: string }): Promise<{ pull_requests?: TaskPullRequestView[] }> {
    const live = await this.rows.liveForTasks(db as Db, [row.id]);
    return live.length ? { pull_requests: live.map((l) => taskPullRequestView(l.pr, l.source)) } : {};
  }
}

/** Task summaries' `pr_summary` (board badges), one query per batch; absent for a task without a live link. */
export class PullRequestSummary {
  private readonly rows = new PullRequestRepository();

  async summaries(db: PlatformDb<any>, taskIds: string[]): Promise<Map<string, { pr_summary: PrSummaryView }>> {
    const byTask = new Map<string, LiveLinkRow[]>();
    for (const l of await this.rows.liveForTasks(db as Db, taskIds)) {
      const list = byTask.get(l.task_id);
      if (list) list.push(l);
      else byTask.set(l.task_id, [l]);
    }
    const out = new Map<string, { pr_summary: PrSummaryView }>();
    for (const [taskId, links] of byTask) {
      const top = mostActive(links);
      out.set(taskId, { pr_summary: { count: links.length, state: summaryState(top), checks: top.pr.checks } });
    }
    return out;
  }
}

/** Open (ready for review) first, then draft, merged, closed. */
const RANK: Record<PrSummaryView["state"], number> = { open: 0, draft: 1, merged: 2, closed: 3 };

function summaryState(l: LiveLinkRow): PrSummaryView["state"] {
  const s = automationState(l.pr);
  return s === "ready" ? "open" : s;
}

/** The most active PR of a task's live links; among equals, the one GitHub updated last. */
function mostActive(links: readonly LiveLinkRow[]): LiveLinkRow {
  return links.reduce((best, l) => {
    const d = RANK[summaryState(l)] - RANK[summaryState(best)];
    return d < 0 || (d === 0 && l.pr.gh_updated_at > best.pr.gh_updated_at) ? l : best;
  });
}
