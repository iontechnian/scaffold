import { invalid } from "@scaffold/platform-core";
import { z } from "zod";
import type { Db } from "../../shared/db.js";
import type { SpaceRepository } from "../space/space.repository.js";
import { STATUS_CATEGORIES } from "../status/status-category.js";
import type { StatusRepository } from "../status/status.repository.js";
import type { TaskHydrator } from "./task-hydrator.js";
import type { TaskQueryService } from "./task-query.service.js";
import type { TaskRow } from "./task-row.js";
import type { TaskSummary } from "./task.dto.js";
import type { TaskRepository } from "./task.repository.js";
import { queryTasksShape } from "./task.shapes.js";

/**
 * The `query_tasks` keys a page's tasks block may use (docs/suite/docs.md §10.1): all but `offset`
 * (a page shows the first `limit`) and `include_archived`.
 */
const { offset: _offset, include_archived: _archived, ...taskListFilterShape } = queryTasksShape;
export { taskListFilterShape };
export const TASK_LIST_FILTER_KEYS: readonly string[] = Object.keys(taskListFilterShape);
const filterSchema = z.object(taskListFilterShape).strict();

/** A tasks block's task, compact (docs.md §10.3). */
export interface TaskListItem {
  ref: string;
  title: string;
  status: string;
  status_category: string;
  assignees: string[];
  priority: string | null;
  /** `ids` only: the task is archived (filters leave archived tasks out, as `query_tasks` does). */
  archived?: true;
}

export type TaskListQuery = { filter: Record<string, unknown>; limit: number } | { ids: string[] };

export interface TaskListResult {
  total: number;
  tasks: TaskListItem[];
  missing?: string[];
}

/**
 * Checks a tasks block's filter against `query_tasks`' shape, without resolving names (a page
 * stays saveable when a space is renamed): VALIDATION naming the key, with what it takes.
 */
export function checkTaskListFilter(filter: Record<string, unknown>): void {
  const parsed = filterSchema.safeParse(filter);
  if (parsed.success) return;
  const issue = parsed.error.issues[0]!;
  if (issue.code === "unrecognized_keys") {
    throw invalid(`Unknown ${issue.keys.length === 1 ? "key" : "keys"} ${issue.keys.map((k) => `"${k}"`).join(", ")}.`, `Valid keys: ${TASK_LIST_FILTER_KEYS.join(", ")}, ids, title, id.`);
  }
  const key = String(issue.path[0] ?? "");
  const described = (taskListFilterShape as Record<string, z.ZodType>)[key]?.description;
  throw invalid(`Its \`${key}\` ${JSON.stringify(filter[key])} isn't valid: ${issue.message}`, `\`${key}\`${described ? `: ${described}` : " takes what query_tasks' does."}`);
}

/**
 * Tasks blocks' lists (docs.md §10.2, `svc.services.taskLists`), what Docs' `TaskListPort` runs as
 * the reader: a filter through `query_tasks`' own query (`view` included) after checking its space
 * and statuses, or refs in order with those that name no task reported as missing and archived ones flagged `archived: true`. Reads only.
 */
export class TaskListService {
  constructor(
    private readonly db: Db,
    private readonly query: TaskQueryService,
    private readonly tasks: TaskRepository,
    private readonly spaces: SpaceRepository,
    private readonly statuses: StatusRepository,
    private readonly hydrator: TaskHydrator,
  ) {}

  async list(input: TaskListQuery): Promise<TaskListResult> {
    return "ids" in input ? this.byRefs(input.ids) : this.byFilter(input.filter, input.limit);
  }

  private async byFilter(filter: Record<string, unknown>, limit: number): Promise<TaskListResult> {
    checkTaskListFilter(filter);
    const input = filterSchema.parse(filter);
    if (input.status?.length) await this.checkStatuses(input.status, input.space);
    const { tasks, total } = await this.query.queryTasks({ ...input, limit });
    return { total, tasks: tasks.map(toItem) };
  }

  /** Each status a name in the space (any space without one) or a category; an unknown one fails, listing the valid ones. */
  private async checkStatuses(wanted: string[], spaceRef: string | undefined): Promise<void> {
    const space = spaceRef ? await this.spaces.resolve(this.db, spaceRef) : null;
    const rows = space ? await this.statuses.forSpace(this.db, space.id) : await this.db.selectFrom("statuses").select(["name", "category"]).execute();
    const names = new Set(rows.map((s) => s.name.toLowerCase()));
    const unknown = wanted.filter((s) => {
      const v = s.trim().toLowerCase();
      return !names.has(v) && !(STATUS_CATEGORIES as readonly string[]).includes(v);
    });
    if (!unknown.length) return;
    const valid = [...new Set(rows.map((s) => s.name))];
    throw invalid(
      `Unknown ${unknown.length === 1 ? "status" : "statuses"} ${unknown.map((s) => `"${s}"`).join(", ")}${space ? ` in ${space.key}` : ""}.`,
      `Valid: the categories ${STATUS_CATEGORIES.join(", ")}, or a status name${space ? ` of ${space.key}` : ""}: ${valid.map((n) => `"${n}"`).join(", ")}.`,
    );
  }

  private async byRefs(refs: string[]): Promise<TaskListResult> {
    const wanted = refs.map((r) => r.trim().toUpperCase());
    const pairs = [...new Set(wanted)].flatMap((ref) => {
      const m = /^([A-Z][A-Z0-9]*)-(\d+)$/.exec(ref);
      return m ? [{ ref, key: m[1]!, number: Number(m[2]) }] : [];
    });
    const rows = pairs.length
      ? ((await this.tasks
          .query(this.db)
          .where((eb) => eb.or(pairs.map((p) => eb.and([eb("s.key", "=", p.key), eb("t.number", "=", p.number)]))))
          .execute()) as TaskRow[])
      : [];
    const archived = new Set(rows.filter((r) => r.archived_at !== null).map((r) => r.id));
    const byRef = new Map((await this.hydrator.hydrate(this.db, rows)).map((s) => [s.ref, s]));
    const tasks: TaskListItem[] = [];
    const missing: string[] = [];
    const seen = new Set<string>();
    for (const ref of wanted) {
      if (seen.has(ref)) continue;
      seen.add(ref);
      const s = byRef.get(ref);
      // A ref the page names stays listed when archived, flagged so it doesn't read as live.
      if (s) tasks.push(archived.has(s.id) ? { ...toItem(s), archived: true } : toItem(s));
      else missing.push(ref);
    }
    return { total: tasks.length, tasks, ...(missing.length ? { missing } : {}) };
  }
}

const toItem = (s: TaskSummary): TaskListItem => ({
  ref: s.ref,
  title: s.title,
  status: s.status,
  status_category: s.status_category,
  assignees: s.assignees,
  priority: s.priority,
});
