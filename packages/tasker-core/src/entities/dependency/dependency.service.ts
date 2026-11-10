import type { Clock } from "../../shared/clock.js";
import type { Db } from "../../shared/db.js";
import { invalid } from "../../shared/errors.js";
import type { ActivityLogger } from "../activity/activity-logger.js";
import type { ActorScope } from "../actor/actor-scope.js";
import type { TaskQueryService } from "../task/task-query.service.js";
import { refOf } from "../task/task-row.js";
import type { TaskDetail } from "../task/task.dto.js";
import type { TaskRepository } from "../task/task.repository.js";
import type { SetDependencyInput } from "./dependency.shapes.js";

export class DependencyService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly tasks: TaskRepository,
    private readonly query: TaskQueryService,
    private readonly activity: ActivityLogger,
    private readonly clock: Clock,
  ) {}

  async setDependency(input: SetDependencyInput): Promise<TaskDetail> {
    const id = await this.db.transaction().execute(async (trx) => {
      const task = await this.tasks.resolveRow(trx, input.task);
      const dep = await this.tasks.resolveRow(trx, input.depends_on);
      if (task.id === dep.id) throw invalid("A task cannot depend on itself.");
      if (input.remove) {
        const res = await trx.deleteFrom("task_dependencies").where("task_id", "=", task.id).where("depends_on_id", "=", dep.id).executeTakeFirst();
        if (Number(res.numDeletedRows) > 0) {
          await this.activity.log(trx, { task_id: task.id, space_id: task.space_id, action: "dependency_removed", summary: `${this.scope.who} removed: ${refOf(task)} no longer depends on ${refOf(dep)}` });
        }
        return task.id;
      }
      const exists = await trx.selectFrom("task_dependencies").select("task_id").where("task_id", "=", task.id).where("depends_on_id", "=", dep.id).executeTakeFirst();
      if (exists) return task.id;
      if (await this.dependsTransitively(trx, dep.id, task.id)) {
        throw invalid(`${refOf(dep)} already (indirectly) depends on ${refOf(task)}; adding this would create a cycle.`);
      }
      await trx.insertInto("task_dependencies").values({ task_id: task.id, depends_on_id: dep.id, created_at: this.clock.now() }).execute();
      await this.activity.log(trx, { task_id: task.id, space_id: task.space_id, action: "dependency_added", summary: `${this.scope.who} made ${refOf(task)} depend on ${refOf(dep)}` });
      return task.id;
    });
    return this.query.getTask({ task: id, comment_limit: 0, activity_limit: 0 });
  }

  /** Does `from` depend (directly or indirectly) on `target`? */
  private async dependsTransitively(db: Db, from: string, target: string): Promise<boolean> {
    const seen = new Set<string>();
    let frontier = [from];
    while (frontier.length) {
      const next = (await db.selectFrom("task_dependencies").select("depends_on_id").where("task_id", "in", frontier).execute()).map((d) => d.depends_on_id);
      if (next.includes(target)) return true;
      frontier = next.filter((n) => !seen.has(n));
      frontier.forEach((n) => seen.add(n));
    }
    return false;
  }
}
