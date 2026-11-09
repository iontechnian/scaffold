import { chunk } from "../../shared/chunk.js";
import type { Clock } from "../../shared/clock.js";
import type { Db } from "../../shared/db.js";
import { isClosed } from "../status/is-closed.js";
import { CLOSED_CATEGORIES, type StatusCategory } from "../status/status-category.js";
import { activeLease } from "./lease.js";
import { intToPriority } from "./priority.js";
import type { TaskSummaryEnricher } from "./task-extensions.js";
import { refOf, type TaskRow } from "./task-row.js";
import type { TaskSummary } from "./task.dto.js";

/** Turns task rows into TaskSummary DTOs, in batches, plus whatever the registered enrichers add. */
export class TaskHydrator {
  constructor(
    private readonly clock: Clock,
    private readonly enrichers: TaskSummaryEnricher[],
  ) {}

  async hydrate(db: Db, rows: TaskRow[]): Promise<TaskSummary[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const assignees = new Map<string, string[]>();
    const tags = new Map<string, string[]>();
    const subs = new Map<string, { open: number; total: number }>();
    const blocked = new Set<string>();
    for (const part of chunk(ids)) {
      for (const a of await db.selectFrom("task_assignees").select(["task_id", "actor_id"]).where("task_id", "in", part).orderBy("assigned_at").execute()) {
        assignees.set(a.task_id, [...(assignees.get(a.task_id) ?? []), a.actor_id]);
      }
      for (const t of await db.selectFrom("task_tags").select(["task_id", "tag"]).where("task_id", "in", part).orderBy("tag").execute()) {
        tags.set(t.task_id, [...(tags.get(t.task_id) ?? []), t.tag]);
      }
      const children = await db
        .selectFrom("tasks as c")
        .innerJoin("statuses as st", "st.id", "c.status_id")
        .select(["c.parent_id", "st.category"])
        .where("c.parent_id", "in", part)
        .where("c.archived_at", "is", null)
        .execute();
      for (const c of children) {
        const s = subs.get(c.parent_id!) ?? { open: 0, total: 0 };
        s.total++;
        if (!isClosed(c.category)) s.open++;
        subs.set(c.parent_id!, s);
      }
    }
    // Sequential on purpose: inside a transaction there is only one connection.
    const extras: Map<string, Partial<TaskSummary>>[] = [];
    for (const e of this.enrichers) extras.push(await e.summaries(db, ids));

    // A task is blocked if it, or any ancestor, depends on an open task: subtasks of a blocked
    // parent can't start either.
    const parentOf = new Map<string, string>();
    for (const r of rows) if (r.parent_id) parentOf.set(r.id, r.parent_id);
    let frontier = [...new Set(parentOf.values())].filter((p) => !parentOf.has(p));
    while (frontier.length) {
      const next: string[] = [];
      for (const part of chunk(frontier)) {
        for (const p of await db.selectFrom("tasks").select(["id", "parent_id"]).where("id", "in", part).execute()) {
          if (p.parent_id && !parentOf.has(p.id)) {
            parentOf.set(p.id, p.parent_id);
            next.push(p.parent_id);
          }
        }
      }
      frontier = [...new Set(next)].filter((p) => !parentOf.has(p));
    }
    const lineage = [...new Set([...ids, ...parentOf.values()])];
    const directlyBlocked = new Set<string>();
    for (const part of chunk(lineage)) {
      const blockers = await db
        .selectFrom("task_dependencies as d")
        .innerJoin("tasks as dt", "dt.id", "d.depends_on_id")
        .innerJoin("statuses as st", "st.id", "dt.status_id")
        .select("d.task_id")
        .where("d.task_id", "in", part)
        .where("st.category", "not in", [...CLOSED_CATEGORIES])
        .where("dt.archived_at", "is", null)
        .execute();
      for (const b of blockers) directlyBlocked.add(b.task_id);
    }
    for (const id of ids) {
      for (let cur: string | undefined = id, depth = 0; cur && depth < 50; cur = parentOf.get(cur), depth++) {
        if (directlyBlocked.has(cur)) {
          blocked.add(id);
          break;
        }
      }
    }
    const at = this.clock.now();
    return rows.map((r) => {
      const summary: TaskSummary = {
        ref: refOf(r),
        id: r.id,
        title: r.title,
        space: r.space_key,
        list: r.list_name,
        list_id: r.list_id,
        status: r.status_name,
        status_category: r.status_category as StatusCategory,
        priority: intToPriority(r.priority),
        assignees: assignees.get(r.id) ?? [],
        tags: tags.get(r.id) ?? [],
        due_at: r.due_at,
        parent_ref: r.parent_number != null ? `${r.space_key}-${r.parent_number}` : null,
        subtasks_open: subs.get(r.id)?.open ?? 0,
        subtasks_total: subs.get(r.id)?.total ?? 0,
        blocked: blocked.has(r.id),
        lease_owner: activeLease(r, at)?.owner ?? null,
        position: r.position,
        updated_at: r.updated_at,
      };
      for (const extra of extras) Object.assign(summary, extra.get(r.id));
      return summary;
    });
  }
}
