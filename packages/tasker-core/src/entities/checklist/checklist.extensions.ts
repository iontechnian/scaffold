import { chunk } from "@scaffold/platform-core";
import type { ActorScope } from "../actor/actor-scope.js";
import type { TaskCreateHook, TaskDetailEnricher, TaskSummaryEnricher } from "../task/task-extensions.js";
import type { TaskSummary } from "../task/task.dto.js";
import type { ChecklistRepository } from "./checklist.repository.js";

/** Task summaries get `checklist: {done, total}` when the task has items. */
export class ChecklistSummary implements TaskSummaryEnricher {
  async summaries(db: Parameters<TaskSummaryEnricher["summaries"]>[0], taskIds: string[]) {
    const out = new Map<string, Partial<TaskSummary>>();
    for (const part of chunk(taskIds)) {
      const counts = await db
        .selectFrom("checklist_items")
        .select(["task_id", (eb) => eb.fn.sum<number>("checked").as("done"), (eb) => eb.fn.countAll<number>().as("total")])
        .where("task_id", "in", part)
        .groupBy("task_id")
        .execute();
      for (const c of counts) out.set(c.task_id, { checklist: { done: Number(c.done ?? 0), total: Number(c.total) } });
    }
    return out;
  }
}

/** get_task lists the checklist items. */
export class ChecklistDetail implements TaskDetailEnricher {
  constructor(private readonly checklists: ChecklistRepository) {}

  detail: TaskDetailEnricher["detail"] = async (db, row) => ({ checklist: await this.checklists.items(db, row.id) });
}

/** create_tasks accepts `checklist: string[]` per task. */
export class ChecklistOnCreate implements TaskCreateHook {
  constructor(
    private readonly scope: ActorScope,
    private readonly checklists: ChecklistRepository,
  ) {}

  onCreate: TaskCreateHook["onCreate"] = (db, { taskId, node, ts }) => this.checklists.insert(db, taskId, node.checklist ?? [], 0, ts, this.scope.actor.id);
}
