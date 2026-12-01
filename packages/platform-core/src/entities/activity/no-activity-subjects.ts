import { ScaffoldError } from "../../shared/errors.js";
import type { ActivitySubjectIds, ActivitySubjectLabels, ActivitySubjectResolver } from "./activity-subject-resolver.js";

/** The resolver used when no loaded module labels activity: entries carry no task or space. */
export class NoActivitySubjects implements ActivitySubjectResolver {
  taskId(): Promise<string> {
    return Promise.reject(noSubjects("task"));
  }

  spaceId(): Promise<string> {
    return Promise.reject(noSubjects("space"));
  }

  async label(rows: ActivitySubjectIds[]): Promise<ActivitySubjectLabels[]> {
    return rows.map(() => ({ task_ref: null, space: null }));
  }
}

function noSubjects(kind: string): ScaffoldError {
  return new ScaffoldError("VALIDATION", `Filtering activity by ${kind} needs the tasker module, which isn't loaded.`, `Call get_activity without "${kind}".`);
}
