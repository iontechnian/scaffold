import type { ActorScope, PlatformServices, Root } from "@scaffold/platform-core";

/** A task as a tasks block lists it (docs/suite/docs.md §10.3): compact. */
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

/** What a tasks block asks for: a filter (`query_tasks`' keys, `view` included) with how many to list, or refs in order. */
export type TaskListQuery = { filter: Record<string, unknown>; limit: number } | { ids: string[] };

/** A list's answer: the total matching, the first ones compact, and for `ids` the refs that don't resolve. */
export interface TaskListResult {
  total: number;
  tasks: TaskListItem[];
  /** `ids` only: refs that name no task (in the order written). */
  missing?: string[];
}

/** Whom a list is run for: the caller's scope with the root and platform services of the scope's database. */
export interface TaskListCaller {
  root: Root<any>;
  scope: ActorScope;
  platform: PlatformServices;
}

/**
 * What Docs takes from Tasker to read tasks blocks (docs/suite/docs.md §10.2, decisions.md D100),
 * matched structurally by Tasker's `TaskerTaskList` and passed in by the server's composition as
 * `DocsNeeds.taskList`, like `subjectActivity`, so docs-core never imports Tasker.
 */
export interface TaskListPort {
  /** The filter keys a block may hold (Tasker's `query_tasks` keys a page uses). */
  readonly filterKeys: readonly string[];
  /** Checks one block's filter values against Tasker's shape, without resolving names: VALIDATION with a hint. */
  check(filter: Record<string, unknown>): void;
  /**
   * Runs it as the caller (their scope and role; `me` is them), so a block shows no more than
   * `query_tasks` would show them. Throws Tasker's error for a filter that fails (an unknown space,
   * list, status or view).
   */
  list(caller: TaskListCaller, query: TaskListQuery): Promise<TaskListResult>;
}

/** The port bound to one caller: what a block kind is given in its read and write contexts. */
export interface TaskListAccess {
  readonly filterKeys: readonly string[];
  check(filter: Record<string, unknown>): void;
  list(query: TaskListQuery): Promise<TaskListResult>;
}

/** Binds the port to the scope Docs' services were built for. */
export function bindTaskList(port: TaskListPort, caller: TaskListCaller): TaskListAccess {
  return {
    filterKeys: port.filterKeys,
    check: (filter) => port.check(filter),
    list: (query) => port.list(caller, query),
  };
}
