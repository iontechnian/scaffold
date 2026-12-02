import { useCallback, useState } from "react";
import type { Route } from "../route";

/** A task opened by one form (a tsk_ id) whose route now shows another (its ref). */
export interface DrawerAlias {
  opened: string;
  ref: string;
}

/** What the drawer is keyed and fetched by: the form it was opened with while the route shows that task's ref. */
export function drawerTaskRef(routeTask: string | undefined, alias: DrawerAlias | null): string | undefined {
  return alias && routeTask === alias.ref ? alias.opened : routeTask;
}

/**
 * The task the drawer shows. When a task opened by its tsk_ id resolves to its ref, the URL shows the
 * ref but the drawer keeps the id it was opened with, so it isn't remounted and doesn't fetch the task again.
 */
export function useDrawerTask(routeTask: string | undefined, replaceRoute: (patch: Partial<Route>) => void) {
  const [alias, setAlias] = useState<DrawerAlias | null>(null);
  const taskRef = drawerTaskRef(routeTask, alias);
  const onResolved = useCallback(
    (ref: string) => {
      if (!taskRef || routeTask === ref) return;
      setAlias({ opened: taskRef, ref });
      replaceRoute({ task: ref });
    },
    [taskRef, routeTask, replaceRoute],
  );
  return { taskRef, onResolved };
}
