import type { ViewDTO } from "../../api";
import type { Route } from "../../route";

const TASK_REF = /^([A-Za-z][A-Za-z0-9]*)-\d+$/;

/**
 * The key of the space whose sidebar contents hold what the route opens (SCAFF-1): a list on a space
 * board, a task (by its ref), or a saved view of one space. That space is expanded, so the active
 * item is never hidden. The space board itself is its own row, so it doesn't count.
 */
export function routeSpace(route: Route, views: ViewDTO[]): string | undefined {
  const ref = route.task?.match(TASK_REF);
  if (ref) return ref[1]!.toUpperCase();
  // A saved view decides alone: an instance-wide one (or one not loaded yet) expands no space, whatever list it filters.
  if (route.saved) return views.find((v) => v.id === route.saved)?.space ?? undefined;
  if (route.view === "space" && route.space && route.list) return route.space;
  return undefined;
}
