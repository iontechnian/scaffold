import { splitLink, type Db as PlatformDb } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";

const ID = /^tsk_[0-9a-z]+$/;

/**
 * Tasker's side of Docs' `SubjectActivityPort` (decisions.md D38), matched structurally like Docs'
 * enrichers are matched to Tasker's interfaces: for an entry about something attached to a task
 * (its stable link, `task://tsk_...`), the task's `task_id` and `space_id`, so the entry shows in
 * get_task's recent activity and under `get_activity`'s task and space filters. `{}` for anything
 * else. Stateless; the server's composition passes one instance in through Docs' needs.
 */
export class TaskActivityColumns {
  async columns(db: PlatformDb<any>, subject: string): Promise<{ task_id?: string; space_id?: string }> {
    const link = splitLink(subject);
    if (link.scheme !== "task" || !ID.test(link.target)) return {};
    const row = await (db as Db).selectFrom("tasks").select(["id", "space_id"]).where("id", "=", link.target).executeTakeFirst();
    return row ? { task_id: row.id, space_id: row.space_id } : {};
  }
}
