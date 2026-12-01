import { chunk, type ActivitySubjectIds, type ActivitySubjectLabels, type ActivitySubjectResolver } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import type { SpaceRepository } from "../space/space.repository.js";
import type { TaskRepository } from "./task.repository.js";

/**
 * How tasks and spaces take part in platform-core's activity log: resolves `get_activity`'s task
 * and space filters, and labels each entry with its task ref and space key (platform.md §1, PLAT-2).
 */
export class TaskActivitySubjects implements ActivitySubjectResolver {
  constructor(
    private readonly db: Db,
    private readonly tasks: TaskRepository,
    private readonly spaces: SpaceRepository,
  ) {}

  async taskId(ref: string): Promise<string> {
    return (await this.tasks.resolveRow(this.db, ref)).id;
  }

  async spaceId(ref: string): Promise<string> {
    return (await this.spaces.resolve(this.db, ref)).id;
  }

  /** The task ref is built from the entry's own space key and the task's number, as before the split. */
  async label(rows: ActivitySubjectIds[]): Promise<ActivitySubjectLabels[]> {
    const spaceIds = [...new Set(rows.map((r) => r.space_id).filter((id): id is string => id != null))];
    const taskIds = [...new Set(rows.map((r) => r.task_id).filter((id): id is string => id != null))];
    const keys = new Map<string, string>();
    for (const part of chunk(spaceIds)) {
      for (const s of await this.db.selectFrom("spaces").select(["id", "key"]).where("id", "in", part).execute()) keys.set(s.id, s.key);
    }
    const numbers = new Map<string, number>();
    for (const part of chunk(taskIds)) {
      for (const t of await this.db.selectFrom("tasks").select(["id", "number"]).where("id", "in", part).execute()) numbers.set(t.id, t.number);
    }
    return rows.map((r) => {
      const space = r.space_id ? (keys.get(r.space_id) ?? null) : null;
      const number = r.task_id ? numbers.get(r.task_id) : undefined;
      return { task_ref: number != null && space ? `${space}-${number}` : null, space };
    });
  }
}
