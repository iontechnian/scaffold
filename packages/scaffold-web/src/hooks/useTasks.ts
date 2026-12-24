import { useEffect, useState } from "react";
import { api, AuthRequired, type SpaceDTO, type TaskSummary } from "../api";
import { withEvidenceOverride } from "../evidence-gate";
import { hasFilters, toQuery } from "../filters";
import { activeFolder } from "../folder-filter";
import type { Route } from "../route";

interface Options {
  route: Route;
  /** The route's space, when the overview has it; a move inside a space keeps the task's status category until the reload. */
  space: SpaceDTO | undefined;
  /** Include subtasks on the board/list. Filtering looks at subtasks anyway, the same as query_tasks does for agents. */
  showSubtasks: boolean;
  /** Bumped when anything changes (including by agents); reloads the tasks. */
  tick: number;
  refresh: () => void;
  onAuthRequired: () => void;
  /** Called with null when a load succeeds, so a stale error banner goes away. */
  onError: (message: string | null) => void;
}

/** Loads the tasks the current route shows (a space or list, "mine" or all) and moves them between statuses. Activity, settings, Docs and Access tokens load none. */
export function useTasks({ route, space, showSubtasks, tick, refresh, onAuthRequired, onError }: Options) {
  const [tasks, setTasks] = useState<TaskSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const filterKey = JSON.stringify(route.filters);
  const folder = route.view === "space" ? activeFolder(space, !!route.list, route.filters.folder)?.id : undefined;

  useEffect(() => {
    // Docs, Access tokens, Users and GitHub show no tasks, and a reload there would clear their error banner (onError(null)).
    if (route.view === "activity" || route.view === "settings" || route.view === "docs" || route.view === "tokens" || route.view === "users" || route.view === "github" || route.view === "cli-login") return;
    let cancelled = false;
    setLoading(true);
    // A folder scopes the board like a list does, so on its own it doesn't bring subtasks in.
    const filtered = hasFilters(route.filters);
    api
      .queryTasks({
        ...toQuery(route.filters),
        space: route.view === "space" ? route.space : undefined,
        folder,
        list: route.view === "space" ? route.list : undefined,
        assignee: route.view === "mine" ? "me" : route.filters.assignee,
        parent: showSubtasks || filtered ? undefined : "none",
        sort: "position",
        limit: 200,
      })
      .then(
        (res) => {
          if (!cancelled) {
            setTasks(res.tasks);
            onError(null);
          }
        },
        (e) => !cancelled && (e instanceof AuthRequired ? onAuthRequired() : onError(e.message)),
      )
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [route.view, route.space, route.list, folder, filterKey, showSubtasks, tick]);

  /** Optimistic: the card moves at once, and the reload after the save settles it (back, if the evidence gate stopped it and the person declined to override). */
  const moveTask = async (ref: string, status: string) => {
    setTasks((ts) => ts.map((t) => (t.ref === ref ? { ...t, status, status_category: (space ? t.status_category : status) as never } : t)));
    try {
      await withEvidenceOverride((override) => api.updateTask(ref, { status, ...(override && { override_evidence: true }) }));
    } catch (e: any) {
      onError(e.message);
    }
    refresh();
  };

  return { tasks, loading, moveTask };
}
