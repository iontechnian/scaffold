import { readFilters, writeFilters, type UiFilters } from "./filters";

// The app's location lives in the URL hash, so reloads and links keep the view, filters and open task.
export type ViewKind = "space" | "mine" | "all" | "activity" | "settings" | "docs" | "tokens" | "users" | "github" | "runners" | "cli-login";

export interface Route {
  view: ViewKind;
  space?: string;
  list?: string;
  task?: string;
  mode: "board" | "list";
  /** Id of the saved view that was opened (TASKER-6); the filters may since have been changed. */
  saved?: string;
  filters: UiFilters;
  /** Docs (view "docs"): the open collection's key, ... */
  collection?: string;
  /** ... the open doc in it (its slug, or a doc_ id), ... */
  doc?: string;
  /**
   * ... the part of it to show: a markdown page's section to scroll to (a heading slug), or a
   * diagram's node or arrow to select and centre (`node=api`, `edge=web-api`), ...
   */
  section?: string;
  /** ... or an asset shown on its own (an `asset://` link), by id. */
  asset?: string;
  /** Runners (view "runners", RUN-7): the selected runner's name. */
  runner?: string;
  /** A CLI sign-in to approve (view "cli-login", PLAT-22): its code, as `scaffold login` prints it. */
  code?: string;
}

export function readRoute(): Route {
  const p = new URLSearchParams(location.hash.replace(/^#\/?/, ""));
  const view = (p.get("view") as ViewKind) || (p.get("space") ? "space" : "all");
  const tasks = carriesSpace(view);
  return {
    view,
    space: tasks ? (p.get("space") ?? undefined) : undefined,
    list: tasks ? (p.get("list") ?? undefined) : undefined,
    task: p.get("task") ?? undefined,
    mode: p.get("mode") === "list" ? "list" : "board",
    saved: p.get("sv") ?? undefined,
    filters: readFilters(p),
    collection: p.get("coll") ?? undefined,
    doc: p.get("doc") ?? undefined,
    section: p.get("sec") ?? undefined,
    asset: p.get("asset") ?? undefined,
    runner: view === "runners" ? (p.get("runner") ?? undefined) : undefined,
    code: view === "cli-login" ? (p.get("code") ?? undefined) : undefined,
  };
}

/**
 * Docs carries no space or list (SCAFF-6): a collection's space comes from the collection, so a space left over
 * from the tasks screen before (or in an old `view=docs` URL) would expand the wrong space's tree in the sidebar.
 */
export const carriesSpace = (view: ViewKind) => view !== "docs";

/** The URL hash for a route, e.g. for a link's href. */
export function routeHash(r: Route): string {
  const p = new URLSearchParams();
  p.set("view", r.view);
  if (r.space && carriesSpace(r.view)) p.set("space", r.space);
  if (r.list && carriesSpace(r.view)) p.set("list", r.list);
  if (r.mode !== "board") p.set("mode", r.mode);
  if (r.saved) p.set("sv", r.saved);
  writeFilters(p, r.filters);
  // Docs' parameters only while Docs is open, so going back to the tasks doesn't carry them along.
  if (r.view === "docs") {
    if (r.collection) p.set("coll", r.collection);
    if (r.doc) p.set("doc", r.doc);
    if (r.section) p.set("sec", r.section);
    if (r.asset) p.set("asset", r.asset);
  }
  if (r.view === "runners" && r.runner) p.set("runner", r.runner);
  if (r.view === "cli-login" && r.code) p.set("code", r.code);
  if (r.task) p.set("task", r.task);
  return `#/${p}`;
}

export function writeRoute(r: Route, replace = false) {
  const hash = routeHash(r);
  if (replace) history.replaceState(null, "", hash);
  else location.hash = hash.slice(1);
}
