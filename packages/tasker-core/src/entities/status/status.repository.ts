import type { Db } from "../../shared/db.js";
import { invalid, notFound } from "@scaffold/platform-core";
import { isClosed } from "./is-closed.js";
import type { StatusesTable } from "./status.table.js";

export class StatusRepository {
  /** A space's statuses in workflow order. */
  forSpace(db: Db, spaceId: string): Promise<StatusesTable[]> {
    return db.selectFrom("statuses").selectAll().where("space_id", "=", spaceId).orderBy("position").execute();
  }

  /** For task input: a status name, a category ("done" → the first done status), or closed/complete(d). */
  resolve(statuses: StatusesTable[], input: string, spaceKey: string): StatusesTable {
    const v = input.trim().toLowerCase();
    const found =
      statuses.find((s) => s.name.toLowerCase() === v) ??
      statuses.find((s) => s.category === v.replace(/[\s-]+/g, "_")) ??
      (v === "closed" || v === "complete" || v === "completed" ? statuses.find((s) => s.category === "done") : undefined);
    if (found) return found;
    throw invalid(
      `Unknown status "${input}" in ${spaceKey}.`,
      `Valid statuses: ${statuses.map((s) => `"${s.name}" (${s.category})`).join(", ")}. You can also pass a category name.`,
    );
  }

  /**
   * Where new tasks start: the first todo status, else the first open one. With `preferBacklog`
   * (the space's `new_tasks_start_in_backlog` process setting) the first backlog status comes first.
   */
  default(statuses: StatusesTable[], options: { preferBacklog?: boolean } = {}): StatusesTable {
    return (
      (options.preferBacklog ? statuses.find((s) => s.category === "backlog") : undefined) ??
      statuses.find((s) => s.category === "todo") ??
      statuses.find((s) => !isClosed(s.category)) ??
      statuses[0]!
    );
  }

  /** For editing statuses: exact (case-insensitive) name or id; categories are deliberately not accepted. */
  find(statuses: StatusesTable[], ref: string, spaceKey: string): StatusesTable {
    const v = ref.trim();
    const found = statuses.find((s) => s.id === v) ?? statuses.find((s) => s.name.toLowerCase() === v.toLowerCase());
    if (found) return found;
    throw notFound(`Status "${v}" in ${spaceKey}`, `Statuses: ${statuses.map((s) => `"${s.name}" (${s.category})`).join(", ")}.`);
  }

  async renumber(db: Db, orderedIds: string[]) {
    for (const [i, id] of orderedIds.entries()) await db.updateTable("statuses").set({ position: i }).where("id", "=", id).execute();
  }
}
