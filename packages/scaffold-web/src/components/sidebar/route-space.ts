import type { CollectionDTO, ViewDTO } from "../../api";
import type { Route } from "../../route";
import { collectionSpaceKey } from "../../space-tree";

const TASK_REF = /^([A-Za-z][A-Za-z0-9]*)-\d+$/;

/**
 * The key of the space whose sidebar contents hold what the route opens (SCAFF-1): a list on a space
 * board, a task (by its ref), a saved view of one space, or an open collection of one (SCAFF-6). That
 * space is expanded, so the active item is never hidden. The space board itself is its own row, so it
 * doesn't count.
 */
export function routeSpace(route: Route, views: ViewDTO[], collections: CollectionDTO[] = []): string | undefined {
  const ref = route.task?.match(TASK_REF);
  if (ref) return ref[1]!.toUpperCase();
  // A saved view decides alone: an instance-wide one (or one not loaded yet) expands no space, whatever list it filters.
  if (route.saved) return views.find((v) => v.id === route.saved)?.space ?? undefined;
  if (route.view === "space" && route.space && route.list) return route.space;
  if (route.view === "docs" && route.collection) {
    const open = collections.find((c) => c.key === route.collection!.toLowerCase());
    return (open && collectionSpaceKey(open)) ?? undefined;
  }
  return undefined;
}
