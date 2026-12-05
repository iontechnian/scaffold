import { useEffect, useRef, useState } from "react";
import { api, type Overview } from "../api";
import { LinkTargetSettler } from "../link-target-settler";
import { readRoute, type Route } from "../route";

/**
 * Settles a list or folder link's route on ids in place (`link-target-settler.ts`), from the overview,
 * or from `api.describeLinks` for an id the overview doesn't list. The settler lives as long as the
 * app, so a reply in flight survives re-renders (StrictMode's double run, a live tick).
 */
export function useLinkTargets(route: Route, overview: Overview | null, replaceRoute: (patch: Partial<Route>) => void) {
  const replace = useRef(replaceRoute);
  replace.current = replaceRoute;
  const [settler] = useState(() => new LinkTargetSettler({ describe: (uris) => api.describeLinks(uris), current: readRoute, replace: (p) => replace.current(p) }));
  useEffect(() => {
    settler.open();
    return () => settler.close();
  }, [settler]);
  useEffect(() => settler.update(overview), [settler, route, overview]);
}
