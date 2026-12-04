import type { Db } from "../../shared/db.js";
import { INSTANCE_SCOPE } from "../../shared/instance-scope.js";
import type { ActorScope, ActorService } from "@scaffold/platform-core";
import type { PlaybookRepository } from "../playbook/playbook.repository.js";
import type { ProcessSettingRepository } from "../playbook/process-setting.repository.js";
import { spaceProcessSettings } from "../playbook/process-view.js";
import type { SpaceService } from "../space/space.service.js";
import { STATUS_CATEGORIES, type StatusCategory } from "../status/status-category.js";
import type { TaskQueryService } from "../task/task-query.service.js";

/** get_overview: one call that orients an agent (spaces, actors, its open tasks, team conventions). */
export class OverviewService {
  constructor(
    private readonly db: Db,
    private readonly location: string,
    private readonly scope: ActorScope,
    private readonly spaceService: SpaceService,
    private readonly actorService: ActorService,
    private readonly query: TaskQueryService,
    private readonly playbooks: PlaybookRepository,
    private readonly settings: ProcessSettingRepository,
  ) {}

  async getOverview() {
    const spaces = await this.spaceService.listSpaces();
    const counts = await this.db
      .selectFrom("tasks as t")
      .innerJoin("statuses as st", "st.id", "t.status_id")
      .select(["t.space_id", "st.category", (eb) => eb.fn.countAll().as("n")])
      .where("t.archived_at", "is", null)
      .groupBy(["t.space_id", "st.category"])
      .execute();
    const actors = await this.actorService.listActors();
    const mine = await this.query.queryTasks({ assignee: "me", limit: 25 });
    const ready = await this.query.queryTasks({ ready_only: true, limit: 1 });
    const custom = new Map<string, object>(await this.playbooks.customByScope(this.db));
    // A space shows its settings by the same rule as get_task's `process` (`spaceProcessSettings`).
    const hasBacklog = new Map(spaces.map((s) => [s.id, s.statuses.some((st) => st.category === "backlog")]));
    for (const [scope, set] of await this.settings.customByScope(this.db)) {
      const shown = scope === INSTANCE_SCOPE ? set : spaceProcessSettings(set, hasBacklog.get(scope) ?? false);
      if (Object.keys(shown).length) custom.set(scope, { ...custom.get(scope), ...shown });
    }

    return {
      // `role` tells clients whether to offer admin-only operations; `works_for`, on an agent token
      // created for a human, names that human, whose personas it shares (decisions.md D48).
      you: { ...this.scope.actor, via: this.scope.via ?? undefined, role: this.scope.role, works_for: (await this.actorService.callerWorksFor()) ?? undefined },
      database: this.location,
      // Customised team conventions (playbooks) and process settings (e.g. evidence_required_for_review).
      // Instance-wide here; per-space ones on each space, which take precedence. Absent means the
      // built-in defaults apply.
      ...(custom.has(INSTANCE_SCOPE) ? { process: custom.get(INSTANCE_SCOPE) } : {}),
      spaces: spaces.map((s) => {
        const byCategory: Partial<Record<StatusCategory, number>> = {};
        for (const c of counts.filter((c) => c.space_id === s.id)) {
          byCategory[c.category as StatusCategory] = Number(c.n);
        }
        return { ...s, task_counts: byCategory, ...(custom.has(s.id) ? { process: custom.get(s.id) } : {}) };
      }),
      actors,
      your_open_tasks: mine.tasks,
      ready_tasks_available: ready.total,
      status_categories: STATUS_CATEGORIES,
    };
  }
}
