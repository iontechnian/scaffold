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

/** The alias while the route still shows its task (either form); null once the route leaves it, so reopening the task later by its ref fetches by that ref. */
export function currentAlias(routeTask: string | undefined, alias: DrawerAlias | null): DrawerAlias | null {
  return alias && (routeTask === alias.ref || routeTask === alias.opened) ? alias : null;
}

/** The alias to record when the drawer, keyed by taskRef, loads a task whose ref is `ref`; null when the route already shows that ref (nothing to replace, so no second fetch). */
export function resolvedAlias(taskRef: string | undefined, routeTask: string | undefined, ref: string): DrawerAlias | null {
  return !taskRef || routeTask === ref ? null : { opened: taskRef, ref };
}

/**
 * The task the drawer shows. When a task opened by its tsk_ id resolves to its ref, the URL shows the
 * ref but the drawer keeps the id it was opened with, so it isn't remounted and doesn't fetch the task again.
 */
export function useDrawerTask(routeTask: string | undefined, replaceRoute: (patch: Partial<Route>) => void) {
  const [stored, setAlias] = useState<DrawerAlias | null>(null);
  const alias = currentAlias(routeTask, stored);
  if (alias !== stored) setAlias(alias);
  const taskRef = drawerTaskRef(routeTask, alias);
  const onResolved = useCallback(
    (ref: string) => {
      const next = resolvedAlias(taskRef, routeTask, ref);
      if (!next) return;
      setAlias(next);
      replaceRoute({ task: ref });
    },
    [taskRef, routeTask, replaceRoute],
  );
  return { taskRef, onResolved };
}
