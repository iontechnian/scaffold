// Board/list filters (TASKER-6): kept in the URL hash so reload and shared links keep them,
// and convertible to and from saved views.
import type { FolderDTO, Overview, Priority, QueryTasksInput, SpaceDTO, ViewDTO, ViewFilters } from "./api";
import { findFolder, folderSpace } from "./folder-filter";
import { allLists } from "./space-lists";

export interface UiFilters {
  /** A folder of the open space, by id (TASKER-45); applies on the space board only (see folder-filter.ts). */
  folder?: string;
  assignee?: string;
  tags: string[];
  priority: Priority[];
  status: string[];
  text?: string;
  ready: boolean;
  /** Show done/cancelled tasks. On by default for plain boards; saved views store their own choice. */
  closed: boolean;
}

export const defaultFilters = (): UiFilters => ({ tags: [], priority: [], status: [], ready: false, closed: true });

export function readFilters(p: URLSearchParams): UiFilters {
  return {
    folder: p.get("folder") || undefined,
    assignee: p.get("assignee") || undefined,
    tags: p.getAll("tag"),
    priority: p.getAll("priority") as Priority[],
    status: p.getAll("status"),
    text: p.get("q") || undefined,
    ready: p.get("ready") === "1",
    closed: p.get("closed") !== "0",
  };
}

export function writeFilters(p: URLSearchParams, f: UiFilters) {
  if (f.folder) p.set("folder", f.folder);
  if (f.assignee) p.set("assignee", f.assignee);
  for (const t of f.tags) p.append("tag", t);
  for (const x of f.priority) p.append("priority", x);
  for (const s of f.status) p.append("status", s);
  if (f.text) p.set("q", f.text);
  if (f.ready) p.set("ready", "1");
  if (!f.closed) p.set("closed", "0");
}

/**
 * True when anything narrows the result beyond the plain board. The folder counts only when it
 * applies to the screen, so pass `activeFolder(...)` (folder-filter.ts); a folder kept in the route
 * while a list is open, or on another space's board, narrows nothing.
 */
export const hasFilters = (f: UiFilters, folder?: FolderDTO) => !!(folder || f.assignee || f.tags.length || f.priority.length || f.status.length || f.text || f.ready || !f.closed);

export function sameFilters(a: UiFilters, b: UiFilters): boolean {
  const norm = (f: UiFilters) => JSON.stringify({ ...f, tags: [...f.tags].sort(), priority: [...f.priority].sort(), status: [...f.status].sort(), text: f.text?.trim() || undefined });
  return norm(a) === norm(b);
}

/** The query_tasks arguments for these filters (space/folder/list/assignee scope is added by the caller). */
export function toQuery(f: UiFilters): Partial<QueryTasksInput> {
  return {
    assignee: f.assignee,
    tags: f.tags.length ? f.tags : undefined,
    priority: f.priority.length ? f.priority : undefined,
    status: f.status.length ? f.status : undefined,
    text: f.text?.trim() || undefined,
    ready_only: f.ready || undefined,
    include_closed: f.closed,
  };
}

/** A view's filters as UI filters; `space` is where it opens, which its folder name is looked up in. */
export function fromView(v: ViewFilters, space?: SpaceDTO): UiFilters {
  return {
    folder: v.folder ? (findFolder(space, v.folder)?.id ?? v.folder) : undefined,
    assignee: v.assignee,
    tags: v.tags ?? [],
    priority: v.priority ?? [],
    status: v.status ?? [],
    text: v.text,
    ready: !!v.ready_only,
    closed: !!v.include_closed,
  };
}

const findSpace = (overview: Overview | null, ref?: string) => {
  const r = ref?.trim().toLowerCase();
  return r ? overview?.spaces.find((s) => s.key.toLowerCase() === r || s.id === ref || s.name.toLowerCase() === r) : undefined;
};

/** Where a saved view opens: its space (from scope or filter) and list, plus its filters. */
export function routeForView(view: ViewDTO, overview: Overview | null) {
  let space: SpaceDTO | undefined = findSpace(overview, view.space ?? view.filters.space);
  let listName = view.filters.list?.trim();
  if (listName && !space && listName.includes("/")) {
    const [key, ...rest] = listName.split("/");
    space = findSpace(overview, key);
    listName = rest.join("/").trim();
  }
  const folderRef = view.filters.folder?.trim();
  if (folderRef && !space) space = folderSpace(overview, folderRef);
  const list = listName ? allLists(space).find((l) => l.id === listName || l.name.toLowerCase() === listName!.toLowerCase()) : undefined;
  return {
    view: space ? ("space" as const) : ("all" as const),
    space: space?.key,
    list: list?.id,
    filters: fromView(view.filters, space),
    saved: view.id,
  };
}

/** Filters to store for the current screen. `scopeSpace` is the space the view is saved in, if any. */
export function toViewFilters(f: UiFilters, ctx: { view: string; space?: SpaceDTO; listName?: string; scopeSpace?: string }): ViewFilters {
  const inSpace = ctx.view === "space" && ctx.space;
  const out: ViewFilters = {
    assignee: ctx.view === "mine" ? "me" : f.assignee,
    tags: f.tags.length ? f.tags : undefined,
    priority: f.priority.length ? f.priority : undefined,
    status: f.status.length ? f.status : undefined,
    text: f.text?.trim() || undefined,
    ready_only: f.ready || undefined,
    include_closed: f.closed || undefined,
  };
  if (inSpace && !ctx.scopeSpace) out.space = ctx.space!.key;
  const folder = inSpace && !ctx.listName ? findFolder(ctx.space, f.folder) : undefined;
  if (folder) out.folder = ctx.scopeSpace ? folder.name : `${ctx.space!.key}/${folder.name}`;
  if (inSpace && ctx.listName) out.list = ctx.scopeSpace ? ctx.listName : `${ctx.space!.key}/${ctx.listName}`;
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined)) as ViewFilters;
}
