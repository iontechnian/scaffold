import type { Db } from "../../shared/db.js";
import { invalid, notFound } from "@scaffold/platform-core";
import type { TaskRow } from "./task-row.js";

export type TaskQueryBuilder = ReturnType<TaskRepository["query"]>;

export class TaskRepository {
  /** Tasks joined with their space key, list, status and parent number (a TaskRow per result). */
  query(db: Db) {
    return db
      .selectFrom("tasks as t")
      .innerJoin("spaces as s", "s.id", "t.space_id")
      .innerJoin("lists as l", "l.id", "t.list_id")
      .innerJoin("statuses as st", "st.id", "t.status_id")
      .leftJoin("tasks as p", "p.id", "t.parent_id")
      .selectAll("t")
      .select(["s.key as space_key", "l.name as list_name", "st.name as status_name", "st.category as status_category", "p.number as parent_number"]);
  }

  /** By ref ("WEB-12") or id ("tsk_..."). */
  async resolveRow(db: Db, ref: string): Promise<TaskRow> {
    const r = ref.trim();
    let q = this.query(db);
    if (r.startsWith("tsk_")) {
      q = q.where("t.id", "=", r);
    } else {
      const m = /^([A-Za-z][A-Za-z0-9]*)-(\d+)$/.exec(r);
      if (!m) throw invalid(`"${r}" is not a task reference.`, 'Use a ref like "WEB-12" or a task id like "tsk_...".');
      q = q.where("s.key", "=", m[1]!.toUpperCase()).where("t.number", "=", Number(m[2]));
    }
    const row = (await q.executeTakeFirst()) as TaskRow | undefined;
    if (!row) throw notFound(`Task "${r}"`, "Use query_tasks to search for tasks.");
    return row;
  }

  /** Reserve the next task number in a space. */
  async nextNumber(db: Db, spaceId: string): Promise<number> {
    const res = await db
      .updateTable("spaces")
      .set((eb) => ({ next_task_number: eb("next_task_number", "+", 1) }))
      .where("id", "=", spaceId)
      .returning("next_task_number")
      .executeTakeFirstOrThrow();
    return Number(res.next_task_number) - 1;
  }

  async descendantIds(db: Db, id: string): Promise<string[]> {
    const out: string[] = [];
    let frontier = [id];
    while (frontier.length) {
      const kids = (await db.selectFrom("tasks").select("id").where("parent_id", "in", frontier).execute()).map((k) => k.id);
      out.push(...kids);
      frontier = kids;
    }
    return out;
  }
}
