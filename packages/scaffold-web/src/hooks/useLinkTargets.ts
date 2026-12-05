import { useEffect, useRef } from "react";
import { api, type Overview } from "../api";
import { settleLinkTarget, spaceOfDescription } from "../link-targets";
import type { Route } from "../route";

/**
 * Settles a list or folder link's route on ids (`link-targets.ts`) in place, from the overview, or
 * from `api.describeLinks` for an id the overview doesn't list. Each such link is described once,
 * so one whose space isn't listed either stays as it is rather than being asked about again.
 */
export function useLinkTargets(route: Route, overview: Overview | null, replaceRoute: (patch: Partial<Route>) => void) {
  const described = useRef(new Set<string>());
  useEffect(() => {
    const fix = settleLinkTarget(route, overview);
    if (!fix || !overview) return;
    if ("patch" in fix) return replaceRoute(fix.patch);
    if (described.current.has(fix.describe)) return;
    described.current.add(fix.describe);
    let live = true;
    api.describeLinks([fix.describe]).then(
      (found) => {
        const patch = live && spaceOfDescription(found[fix.describe], overview);
        if (patch) replaceRoute(patch);
      },
      () => {}, // the board shows what it can without the space, as for any unknown target
    );
    return () => {
      live = false;
    };
  }, [route, overview, replaceRoute]);
}
