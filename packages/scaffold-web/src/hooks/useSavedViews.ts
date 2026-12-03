import { useEffect, useState } from "react";
import { api, type ListDTO, type Overview, type SpaceDTO, type ViewDTO } from "../api";
import { fromView, routeForView, sameFilters, toViewFilters } from "../filters";
import type { Route } from "../route";

interface Options {
  route: Route;
  overview: Overview | null;
  /** The route's space and list, when it has them; they scope the filters a view saves. */
  space: SpaceDTO | undefined;
  list: ListDTO | undefined;
  /** Bumped when anything changes (including by agents); reloads the views. */
  tick: number;
  navigate: (patch: Partial<Route>) => void;
  refresh: () => void;
  onError: (message: string) => void;
}

/** Saved views (TASKER-6): the list, which one is open, and saving, updating, renaming and deleting them. */
export function useSavedViews({ route, overview, space, list, tick, navigate, refresh, onError }: Options) {
  const [views, setViews] = useState<ViewDTO[]>([]);
  useEffect(() => {
    api.views().then(setViews, () => {});
  }, [tick]);

  const activeView = route.saved ? views.find((v) => v.id === route.saved) : undefined;
  const viewModified = !!activeView && !sameFilters(route.filters, fromView(activeView.filters, space));
  const scoped = (scopeSpace?: string) => toViewFilters(route.filters, { view: route.view, space: route.view === "space" ? space : undefined, listName: list?.name, scopeSpace });
  const replace = (v: ViewDTO) => setViews((vs) => vs.map((x) => (x.id === v.id ? v : x)));

  const openView = (v: ViewDTO) => navigate({ ...routeForView(v, overview), task: undefined });
  const saveView = async (name: string, scope: string | undefined) => {
    const v = await api.createView({ name, space: scope, filters: scoped(scope) });
    setViews((vs) => [...vs, v]);
    navigate({ saved: v.id });
    refresh();
  };
  const updateActiveView = async () => {
    if (!activeView) return;
    try {
      replace(await api.updateView(activeView.id, { filters: scoped(activeView.space ?? undefined) }));
      refresh();
    } catch (e: any) {
      onError(e.hint ? `${e.message} ${e.hint}` : e.message);
    }
  };
  const renameView = async (view: ViewDTO, name: string) => {
    replace(await api.updateView(view.id, { name }));
    refresh();
  };
  const deleteView = async (view: ViewDTO) => {
    await api.deleteView(view.id);
    setViews((vs) => vs.filter((x) => x.id !== view.id));
    if (route.saved === view.id) navigate({ saved: undefined });
    refresh();
  };
  /** Human-readable description of the current filters, shown when saving a view. */
  const filterSummary = () => {
    const parts = Object.entries(scoped()).map(([k, v]) => `${k.replace("_", " ")} ${Array.isArray(v) ? v.join(", ") : v === true ? "" : v}`.trim());
    return parts.length ? parts.join("; ") : "none";
  };

  return { views, activeView, viewModified, openView, saveView, updateActiveView, renameView, deleteView, filterSummary };
}
