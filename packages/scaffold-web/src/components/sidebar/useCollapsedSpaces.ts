import { useEffect, useLayoutEffect, useState } from "react";
import type { CollectionDTO, SpaceDTO, ViewDTO } from "../../api";
import type { Route } from "../../route";
import { allCollapsed, pruneSpaces, readCollapsedSpaces, toggleAllSpaces, toggleSpace, writeCollapsedSpaces } from "./collapsed-spaces";
import { routeSpace } from "./route-space";

/**
 * The sidebar's collapsed spaces (SCAFF-1), kept in this browser. Navigating to a list, task or view in
 * a collapsed space (or one of its collections, SCAFF-6) expands it (before paint, so it never flashes hidden); collapsing it again afterwards
 * is the person's choice and is kept. `spaces` is undefined until the overview has loaded; once it has,
 * ids of spaces no longer listed are left out of storage.
 */
export function useCollapsedSpaces(spaces: SpaceDTO[] | undefined, route: Route, views: ViewDTO[], collections: CollectionDTO[] = []) {
  const [collapsed, setCollapsed] = useState(readCollapsedSpaces);
  const key = routeSpace(route, views, collections);
  const holder = key ? spaces?.find((s) => s.key.toUpperCase() === key.toUpperCase())?.id : undefined;

  useLayoutEffect(() => {
    if (!holder) return;
    setCollapsed((c) => (c.has(holder) ? toggleSpace(c, holder) : c));
  }, [holder, route.list, route.task, route.saved, route.collection]); // each newly opened item, not just a new space

  const ids = spaces?.map((s) => s.id) ?? [];
  const known = spaces ? ids.join(" ") : undefined;
  useEffect(() => {
    writeCollapsedSpaces(known === undefined ? collapsed : pruneSpaces(collapsed, known.split(" ")));
  }, [collapsed, known]);

  return {
    isCollapsed: (id: string) => collapsed.has(id),
    toggle: (id: string) => setCollapsed((c) => toggleSpace(c, id)),
    allCollapsed: allCollapsed(collapsed, ids),
    toggleAll: () => setCollapsed((c) => toggleAllSpaces(c, ids)),
  };
}
