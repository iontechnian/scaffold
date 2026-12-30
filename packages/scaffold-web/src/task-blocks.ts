import type { BlockDTO, Priority, TaskListItem } from "./api";
import { defaultFilters, type UiFilters } from "./filters";
import type { Route } from "./route";

/**
 * Task-list blocks in pages (docs.md §10, DOCS-21): a ```` ```tasks ```` fence of YAML, either a
 * `query_tasks` filter or `ids`, plus `title` and `id`. The renderer leaves a placeholder holding
 * the fence's text (`TASKS_ATTR`), the server resolves the text as the reader
 * (`api.resolveBlocks`), and `useTaskBlocks` draws the list in the placeholder. These are the pure
 * pieces: the fence's text, what a resolved block shows, the board it opens as, and the text the
 * Insert form writes.
 */

/** The placeholder's attribute holding the block's whole fence, as the server resolves it. */
export const TASKS_ATTR = "data-tasks";

/** The whole fence for a body (what `resolveBlocks` reads as one tasks block). */
export const tasksFence = (body: string) => `\`\`\`tasks\n${body.replace(/\n+$/, "")}\n\`\`\``;

/** Whether a fenced code block's info string makes it a tasks block (its first word is `tasks`). */
export const isTasksInfo = (info: string | undefined) => (info ?? "").trim().split(/\s+/)[0] === "tasks";

/** A resolved tasks block as the web shows it. */
export interface TaskBlockView {
  title?: string;
  ids?: string[];
  filter?: Record<string, unknown>;
  /** How many tasks match (a filter) or are named (ids), when resolved. */
  total?: number;
  tasks: TaskListItem[];
  /** `ids` that name no task. */
  missing: string[];
  /** Why the block can't be listed here: its error (with its hint), or Tasker isn't loaded. */
  problem?: { message: string; hint?: string };
}

/** What a resolved block (`BlockDTO`) shows. */
export function taskBlockView(block: BlockDTO): TaskBlockView {
  const c = block as BlockDTO & { title?: string; ids?: string[]; filter?: Record<string, unknown>; total?: number; tasks?: TaskListItem[]; missing?: string[]; unavailable?: string };
  const problem = block.error ? { message: block.error.message, hint: block.error.hint } : c.unavailable ? { message: `Can't list these tasks: ${c.unavailable}.` } : undefined;
  return {
    ...(typeof c.title === "string" ? { title: c.title } : {}),
    ...(c.ids ? { ids: c.ids } : {}),
    ...(c.filter ? { filter: c.filter } : {}),
    ...(typeof c.total === "number" ? { total: c.total } : {}),
    tasks: c.tasks ?? [],
    missing: c.missing ?? [],
    ...(problem ? { problem } : {}),
  };
}

/** One line on a block: "7 tasks", "Showing 20 of 31 tasks", "2 tasks, 1 missing", or its error. */
export function taskBlockSummary(view: TaskBlockView): string {
  if (view.problem) return view.problem.hint ? `${view.problem.message} ${view.problem.hint}` : view.problem.message;
  const total = view.total ?? view.tasks.length;
  const noun = total === 1 ? "task" : "tasks";
  const count = view.tasks.length < total ? `Showing ${view.tasks.length} of ${total} ${noun}` : `${total} ${noun}`;
  return view.missing.length ? `${count}, ${view.missing.length} missing` : count;
}

/** Filter keys the board's filters can show; a filter with any other key (a saved view, a custom field, ...) has no "Open as a list". */
const ROUTE_KEYS = new Set(["space", "list", "status", "tags", "assignee", "priority", "text", "ready_only", "include_closed", "sort", "limit"]);

// Lists only, as `query_tasks` takes them: the server refuses a bare `status: todo`, so it has no link either.
const strings = (v: unknown): string[] | null => {
  if (v === undefined) return [];
  return Array.isArray(v) && v.every((x) => typeof x === "string") ? (v as string[]) : null;
};

/**
 * The board, as a list, filtered the same way as a block's filter ("Open as a list"): its space's
 * (or every space's) tasks with the same list, status, tags, assignee, priority, text, ready and
 * closed filters. Null when the filter holds what the board can't show (a saved view, custom fields,
 * parent, folder, dates), or for an `ids` block. `sort` and `limit` only order and cut the list.
 * The board is routed by space key, while a block may name its space by key, name or id: the key is
 * taken from the refs it lists (`tasks`), else the value when it is written as a key (uppercase);
 * otherwise there is no link, rather than one to an empty board.
 */
export function taskBlockRoute(filter: Record<string, unknown> | undefined, tasks: readonly { ref: string }[] = []): Partial<Route> | null {
  if (!filter || Object.keys(filter).some((k) => !ROUTE_KEYS.has(k))) return null;
  const { space, list, assignee, text } = filter;
  const status = strings(filter.status);
  const tags = strings(filter.tags);
  const priority = strings(filter.priority);
  if (!status || !tags || !priority) return null;
  if ([space, list, assignee, text].some((v) => v !== undefined && typeof v !== "string")) return null;
  if (list !== undefined && space === undefined) return null; // a list is found by name in its space
  const key = space === undefined ? undefined : (tasks[0]?.ref.replace(/-\d+$/, "") ?? (/^[A-Z][A-Z0-9]*$/.test(space as string) ? (space as string) : null));
  if (key === null) return null;
  const filters: UiFilters = {
    ...defaultFilters(),
    assignee: assignee as string | undefined,
    tags,
    priority: priority as Priority[],
    status,
    text: text as string | undefined,
    ready: filter.ready_only === true,
    closed: filter.include_closed === true,
  };
  return key
    ? { view: "space", space: key, list: list as string | undefined, task: undefined, saved: undefined, mode: "list", filters }
    : { view: "all", space: undefined, list: undefined, task: undefined, saved: undefined, mode: "list", filters };
}

/** What the Insert > Task list form writes: a filter, or tasks picked by ref. */
export type TaskListSpec =
  | { kind: "filter"; title?: string; space?: string; list?: string; status: string[]; tags: string[]; assignee?: string; priority: string[]; view?: string; includeClosed: boolean }
  | { kind: "ids"; title?: string; ids: string[] };

const RESERVED = /^(?:true|false|yes|no|on|off|null|y|n|~)$/i;

/** A YAML scalar: plain when it reads back as the same string, else double-quoted (JSON's quoting is valid YAML). */
export function yamlScalar(s: string): string {
  return /^[A-Za-z_/][A-Za-z0-9_ ./-]*$/.test(s) && !/ $/.test(s) && !RESERVED.test(s) ? s : JSON.stringify(s);
}

/** Always a flow list, even of one: `query_tasks` takes `status`, `tags` and `priority` as lists and refuses a bare scalar. */
const yamlList = (xs: string[]) => `[${xs.map(yamlScalar).join(", ")}]`;

/** The block's YAML body for what the form holds, with `id` first, so links to it (#block=<id>) are easy to find. */
export function tasksBlockBody(spec: TaskListSpec, id: string): string {
  const lines = [`id: ${id}`];
  const title = spec.title?.trim();
  if (title) lines.push(`title: ${yamlScalar(title)}`);
  if (spec.kind === "ids") {
    lines.push(`ids: [${spec.ids.map((r) => r.trim().toUpperCase()).join(", ")}]`);
    return lines.join("\n");
  }
  const add = (key: string, v: string | undefined) => v?.trim() && lines.push(`${key}: ${yamlScalar(v.trim())}`);
  const addList = (key: string, xs: string[]) => {
    const kept = xs.map((x) => x.trim()).filter(Boolean);
    if (kept.length) lines.push(`${key}: ${yamlList(kept)}`);
  };
  add("view", spec.view);
  add("space", spec.space);
  add("list", spec.list);
  addList("status", spec.status);
  addList("tags", spec.tags);
  add("assignee", spec.assignee);
  addList("priority", spec.priority);
  if (spec.includeClosed) lines.push("include_closed: true");
  return lines.join("\n");
}

/** Whether the form holds enough to write a block: refs picked, or at least one filter. */
export function specReady(spec: TaskListSpec): boolean {
  if (spec.kind === "ids") return spec.ids.length > 0;
  return !!(spec.view?.trim() || spec.space?.trim() || spec.status.length || spec.tags.length || spec.assignee?.trim() || spec.priority.length);
}

/** A slug for a block id from its title ("UI work" → "ui-work"), "tasks" without one. */
const slugOf = (title: string | undefined) =>
  (title ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "") || "tasks";

/** A block id no block in `content` uses yet: the title's slug, then `-2`, `-3`, ... (ids are unique per page). */
export function freshBlockId(content: string, title?: string): string {
  const used = new Set([...content.matchAll(/^\s*id:\s*["']?([a-z0-9-]+)["']?\s*$/gm)].map((m) => m[1]!));
  const base = slugOf(title);
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

/** The whole fence the Insert form puts in the page. */
export const tasksBlockText = (spec: TaskListSpec, content: string) => tasksFence(tasksBlockBody(spec, freshBlockId(content, spec.title)));
