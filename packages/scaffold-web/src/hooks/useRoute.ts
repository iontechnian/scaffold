import { useCallback, useEffect, useState } from "react";
import { defaultFilters, type UiFilters } from "../filters";
import { readRoute, writeRoute, type Route } from "../route";

/** The URL-hash route as React state, with the ways the app changes it. */
export function useRoute() {
  const [route, setRouteState] = useState<Route>(readRoute);
  useEffect(() => {
    const onHash = () => setRouteState(readRoute());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const navigate = useCallback((patch: Partial<Route>) => writeRoute({ ...readRoute(), ...patch }), []);
  /** Corrects the current route in place (no new history entry), e.g. a task opened by id shown by its ref. */
  const replaceRoute = useCallback((patch: Partial<Route>) => {
    writeRoute({ ...readRoute(), ...patch }, true);
    setRouteState(readRoute());
  }, []);
  /** Filter edits replace the history entry instead of adding one per keystroke or click. */
  const setFilters = useCallback((patch: Partial<UiFilters>) => {
    const r = readRoute();
    writeRoute({ ...r, filters: { ...r.filters, ...patch } }, true);
    setRouteState(readRoute());
  }, []);
  /** Sidebar navigation starts from a clean board. */
  const navigateClean = useCallback((patch: Partial<Route>) => navigate({ saved: undefined, filters: defaultFilters(), ...patch }), [navigate]);
  return { route, navigate, replaceRoute, setFilters, navigateClean };
}
