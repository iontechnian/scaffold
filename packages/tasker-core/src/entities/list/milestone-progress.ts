import type { Db } from "../../shared/db.js";
import type { ListDTO, MilestoneProgress } from "./list.dto.js";

/**
 * Fills `progress` on the milestone lists among `lists` (SCAFF-3), in one grouped query however many
 * there are: the lists' top-level, non-archived tasks, by status category. `done` counts the `done`
 * category; `cancelled` tasks count in neither `done` nor `total`. Plain lists are returned unchanged.
 */
export async function withMilestoneProgress<L extends ListDTO>(db: Db, lists: L[]): Promise<L[]> {
  const ids = lists.filter((l) => l.milestone).map((l) => l.id);
  if (!ids.length) return lists;
  const rows = await db
    .selectFrom("tasks as t")
    .innerJoin("statuses as st", "st.id", "t.status_id")
    .select(["t.list_id", "st.category", (eb) => eb.fn.countAll().as("n")])
    .where("t.list_id", "in", ids)
    .where("t.parent_id", "is", null)
    .where("t.archived_at", "is", null)
    .where("st.category", "!=", "cancelled")
    .groupBy(["t.list_id", "st.category"])
    .execute();
  const progress = new Map<string, MilestoneProgress>(ids.map((id) => [id, { done: 0, total: 0 }]));
  for (const r of rows) {
    const p = progress.get(r.list_id)!;
    const n = Number(r.n);
    p.total += n;
    if (r.category === "done") p.done += n;
  }
  return lists.map((l) => (l.milestone ? { ...l, progress: progress.get(l.id)! } : l));
}
