import { splitLink, type Db as PlatformDb } from "@scaffold/platform-core";
import { ListActivityColumns } from "./entities/list/list-activity-columns.js";
import { TaskActivityColumns } from "./entities/task/task-activity-columns.js";

/**
 * Tasker's implementation of Docs' `SubjectActivityPort` (decisions.md D38, D61), matched
 * structurally: the activity columns for an attachment subject Tasker owns, picked by the link's
 * scheme (a task's `task_id` and `space_id`, a list's `space_id`), `{}` for any other. The server's
 * composition passes one instance in through Docs' needs; a new subject scheme is one line here.
 */
export class TaskerSubjectActivity {
  private readonly byScheme = new Map<string, { columns(db: PlatformDb<any>, subject: string): Promise<{ task_id?: string; space_id?: string }> }>([
    ["task", new TaskActivityColumns()],
    ["list", new ListActivityColumns()],
  ]);

  async columns(db: PlatformDb<any>, subject: string): Promise<{ task_id?: string; space_id?: string }> {
    return (await this.byScheme.get(splitLink(subject).scheme)?.columns(db, subject)) ?? {};
  }
}
