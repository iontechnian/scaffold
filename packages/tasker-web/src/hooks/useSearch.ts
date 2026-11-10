import { useEffect, useState } from "react";

/**
 * The search box's text: local for typing, mirrored into the route's text filter after a short pause,
 * and following the route when a saved view is opened or the filters are cleared.
 */
export function useSearch(routeText: string | undefined, setText: (text: string | undefined) => void) {
  const [search, setSearch] = useState(routeText ?? "");
  useEffect(() => setSearch(routeText ?? ""), [routeText]);
  useEffect(() => {
    if ((search.trim() || undefined) === routeText) return;
    const t = setTimeout(() => setText(search.trim() || undefined), 300);
    return () => clearTimeout(t);
  }, [search]);
  return [search, setSearch] as const;
}
