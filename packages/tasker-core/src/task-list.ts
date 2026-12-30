import type { ActorScope, PlatformServices, Root as PlatformRoot } from "@scaffold/platform-core";
import { createServices, type Root, type TaskerServices } from "./container.js";
import { checkTaskListFilter, TASK_LIST_FILTER_KEYS, type TaskListQuery, type TaskListResult } from "./entities/task/task-list.service.js";

/** Whom a list runs for, as Docs passes it: the reader's scope and its database's root and platform services. */
interface TaskListCaller {
  root: PlatformRoot<any>;
  scope: ActorScope;
  platform: PlatformServices;
}

/**
 * Tasker's implementation of Docs' `TaskListPort` (docs/suite/docs.md §10.2, decisions.md D100),
 * matched structurally and passed in by the server's composition as `DocsNeeds.taskList`, like
 * `TaskerSubjectActivity`. It runs a page's tasks blocks with Tasker's services built for the
 * reader's scope (`svc.services.taskLists`), so a block means what `query_tasks` means, `me` is the
 * reader and it shows no more than they may see. The services are built once per caller.
 */
export class TaskerTaskList {
  readonly filterKeys = TASK_LIST_FILTER_KEYS;
  private readonly built = new WeakMap<TaskListCaller, TaskerServices>();

  check(filter: Record<string, unknown>): void {
    checkTaskListFilter(filter);
  }

  list(caller: TaskListCaller, query: TaskListQuery): Promise<TaskListResult> {
    let services = this.built.get(caller);
    if (!services) this.built.set(caller, (services = createServices(caller.root as Root, caller.scope, caller.platform)));
    return services.taskLists.list(query);
  }
}
