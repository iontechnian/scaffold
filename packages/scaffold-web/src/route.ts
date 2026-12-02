import { readFilters, writeFilters, type UiFilters } from "./filters";

// The app's location lives in the URL hash, so reloads and links keep the view, filters and open task.
export type ViewKind = "space" | "mine" | "all" | "activity" | "settings";

export interface Route {
  view: ViewKind;
  space?: string;
  list?: string;
  task?: string;
  mode: "board" | "list";
  /** Id of the saved view that was opened (TASKER-6); the filters may since have been changed. */
  saved?: string;
  filters: UiFilters;
}

export function readRoute(): Route {
  const p = new URLSearchParams(location.hash.replace(/^#\/?/, ""));
  return {
    view: (p.get("view") as ViewKind) || (p.get("space") ? "space" : "all"),
    space: p.get("space") ?? undefined,
    list: p.get("list") ?? undefined,
    task: p.get("task") ?? undefined,
    mode: p.get("mode") === "list" ? "list" : "board",
    saved: p.get("sv") ?? undefined,
    filters: readFilters(p),
  };
}

/** The URL hash for a route, e.g. for a link's href. */
export function routeHash(r: Route): string {
  const p = new URLSearchParams();
  p.set("view", r.view);
  if (r.space) p.set("space", r.space);
  if (r.list) p.set("list", r.list);
  if (r.mode !== "board") p.set("mode", r.mode);
  if (r.saved) p.set("sv", r.saved);
  writeFilters(p, r.filters);
  if (r.task) p.set("task", r.task);
  return `#/${p}`;
}

export function writeRoute(r: Route, replace = false) {
  const hash = routeHash(r);
  if (replace) history.replaceState(null, "", hash);
  else location.hash = hash.slice(1);
}
