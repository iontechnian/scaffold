import { useCallback, useEffect, useMemo, useState } from "react";
import { api, AuthRequired, type Overview, type SpaceDTO, type TaskSummary, type ViewDTO } from "./api";
import { ActivityFeed } from "./components/ActivityFeed";
import { Board } from "./components/Board";
import { FilterBar } from "./components/FilterBar";
import { ListView } from "./components/ListView";
import { Modal } from "./components/Modal";
import { QuickAdd } from "./components/QuickAdd";
import { Sidebar } from "./components/Sidebar";
import { SpaceSettings } from "./components/SpaceSettings";
import { TaskDrawer } from "./components/TaskDrawer";
import { DeleteViewDialog, RenameViewDialog, SaveViewDialog } from "./components/ViewDialogs";
import { defaultFilters, fromView, hasFilters, routeForView, sameFilters, toQuery, toViewFilters, type UiFilters } from "./filters";
import { useLiveTick } from "./hooks/useLiveTick";
import { readRoute, writeRoute, type Route } from "./route";
import { Icon } from "./util";

/** The signed-in app: sidebar, top bar, filter bar, board/list/activity/settings, drawer and dialogs. */
export function Workspace({ onAuthRequired, onSignOut }: { onAuthRequired: () => void; onSignOut?: () => void }) {
  const [route, setRouteState] = useState<Route>(readRoute);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [tasks, setTasks] = useState<TaskSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState(route.filters.text ?? "");
  const [showSubtasks, setShowSubtasks] = useState(false);
  const [modal, setModal] = useState<null | { kind: "space" } | { kind: "list"; space: string }>(null);
  const [tick, refresh] = useLiveTick();
  const [views, setViews] = useState<ViewDTO[]>([]);
  const [viewDialog, setViewDialog] = useState<null | { kind: "save" } | { kind: "rename" | "delete"; view: ViewDTO }>(null);

  useEffect(() => {
    const onHash = () => setRouteState(readRoute());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const navigate = useCallback((patch: Partial<Route>) => writeRoute({ ...readRoute(), ...patch }), []);
  /** Filter edits replace the history entry instead of adding one per keystroke or click. */
  const setFilters = useCallback((patch: Partial<UiFilters>) => {
    const r = readRoute();
    writeRoute({ ...r, filters: { ...r.filters, ...patch } }, true);
    setRouteState(readRoute());
  }, []);
  /** Sidebar navigation starts from a clean board. */
  const navigateClean = useCallback((patch: Partial<Route>) => navigate({ saved: undefined, filters: defaultFilters(), ...patch }), [navigate]);

  useEffect(() => {
    api.overview().then(setOverview, (e) => (e instanceof AuthRequired ? onAuthRequired() : setError(String(e.message ?? e))));
    api.views().then(setViews, () => {});
  }, [tick]);

  // Search box: local for typing, mirrored into the URL after a short pause; follows the URL when a view is opened.
  useEffect(() => setSearch(route.filters.text ?? ""), [route.filters.text]);
  useEffect(() => {
    if ((search.trim() || undefined) === route.filters.text) return;
    const t = setTimeout(() => setFilters({ text: search.trim() || undefined }), 300);
    return () => clearTimeout(t);
  }, [search]);

  const activeView = route.saved ? views.find((v) => v.id === route.saved) : undefined;
  const viewModified = !!activeView && !sameFilters(route.filters, fromView(activeView.filters));
  const filterKey = JSON.stringify(route.filters);

  const space: SpaceDTO | undefined = useMemo(
    () => (route.space ? overview?.spaces.find((s) => s.key === route.space) : undefined),
    [overview, route.space],
  );
  const list = space?.lists.find((l) => l.id === route.list);

  useEffect(() => {
    if (route.view === "activity" || route.view === "settings") return;
    let cancelled = false;
    setLoading(true);
    const filtered = hasFilters(route.filters);
    api
      .queryTasks({
        ...toQuery(route.filters),
        space: route.view === "space" ? route.space : undefined,
        list: route.view === "space" ? route.list : undefined,
        assignee: route.view === "mine" ? "me" : route.filters.assignee,
        // Filtering looks at subtasks too, the same as query_tasks does for agents.
        parent: showSubtasks || filtered ? undefined : "none",
        sort: "position",
        limit: 200,
      })
      .then(
        (res) => {
          if (!cancelled) {
            setTasks(res.tasks);
            setError(null);
          }
        },
        (e) => !cancelled && (e instanceof AuthRequired ? onAuthRequired() : setError(e.message)),
      )
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [route.view, route.space, route.list, filterKey, showSubtasks, tick]);

  // Saved views (TASKER-6)
  const openView = (v: ViewDTO) => navigate({ ...routeForView(v, overview), task: undefined });
  const saveView = async (name: string, scope: string | undefined) => {
    const filters = toViewFilters(route.filters, { view: route.view, space: route.view === "space" ? space : undefined, listName: list?.name, scopeSpace: scope });
    const v = await api.createView({ name, space: scope, filters });
    setViews((vs) => [...vs, v]);
    navigate({ saved: v.id });
    refresh();
  };
  const updateActiveView = async () => {
    if (!activeView) return;
    const filters = toViewFilters(route.filters, { view: route.view, space: route.view === "space" ? space : undefined, listName: list?.name, scopeSpace: activeView.space ?? undefined });
    try {
      const v = await api.updateView(activeView.id, { filters });
      setViews((vs) => vs.map((x) => (x.id === v.id ? v : x)));
      refresh();
    } catch (e: any) {
      setError(e.hint ? `${e.message} ${e.hint}` : e.message);
    }
  };
  const knownTags = useMemo(() => [...new Set(tasks.flatMap((t) => t.tags))].sort(), [tasks]);
  const filterSummary = () => {
    const f = toViewFilters(route.filters, { view: route.view, space: route.view === "space" ? space : undefined, listName: list?.name });
    const parts = Object.entries(f).map(([k, v]) => `${k.replace("_", " ")} ${Array.isArray(v) ? v.join(", ") : v === true ? "" : v}`.trim());
    return parts.length ? parts.join("; ") : "none";
  };

  const moveTask = async (ref: string, status: string) => {
    setTasks((ts) => ts.map((t) => (t.ref === ref ? { ...t, status, status_category: (space ? t.status_category : status) as never } : t)));
    try {
      await api.updateTask(ref, { status });
    } catch (e: any) {
      setError(e.message);
    }
    refresh();
  };

  const quickAdd = async (title: string) => {
    if (!route.space) return;
    const res = await api.createTasks({ space: route.space, list: route.list, tasks: [{ title }] });
    refresh();
    if (res.created[0]) navigate({ task: res.created[0].ref });
  };

  const title = activeView
    ? activeView.name
    : route.view === "settings"
      ? `${space?.name ?? route.space ?? ""} settings`
      : route.view === "mine" ? "My tasks" : route.view === "activity" ? "Activity" : route.view === "all" ? "All tasks" : space ? (list ? `${space.name} / ${list.name}` : space.name) : "…";

  return (
    <div className="app">
      <Sidebar
        overview={overview}
        route={route}
        navigate={navigateClean}
        onNewSpace={() => setModal({ kind: "space" })}
        onNewList={(s) => setModal({ kind: "list", space: s })}
        onSignOut={onSignOut}
        views={views}
        onOpenView={openView}
        onRenameView={(view) => setViewDialog({ kind: "rename", view })}
        onDeleteView={(view) => setViewDialog({ kind: "delete", view })}
      />
      <main className="main">
        <header className="topbar">
          <div className="crumbs">
            {(route.view === "space" || route.view === "settings") && route.space && <span className="space-key">{route.space}</span>}
            <h1>{title}</h1>
            {activeView && (
              <span className="view-badge" title={viewModified ? "The filters differ from the saved view" : "Saved view, shared with everyone"}>
                <Icon name="filter" size={11} /> {viewModified ? "view · edited" : "view"}
              </span>
            )}
            {loading && <span className="spinner" aria-label="Loading" />}
          </div>
          {route.view === "settings" && space && (
            <div className="toolbar">
              <button className="btn" onClick={() => navigate({ view: "space", list: undefined })}>
                <Icon name="board" size={14} /> Back to board
              </button>
            </div>
          )}
          {route.view !== "activity" && route.view !== "settings" && (
            <div className="toolbar">
              <div className="search">
                <Icon name="search" size={14} />
                <input placeholder="Search tasks" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <label className="toggle">
                <input type="checkbox" checked={showSubtasks} onChange={(e) => setShowSubtasks(e.target.checked)} />
                Subtasks
              </label>
              <div className="segmented">
                <button className={route.mode === "board" ? "on" : ""} onClick={() => navigate({ mode: "board" })}>
                  <Icon name="board" size={14} /> Board
                </button>
                <button className={route.mode === "list" ? "on" : ""} onClick={() => navigate({ mode: "list" })}>
                  <Icon name="list" size={14} /> List
                </button>
              </div>
            </div>
          )}
        </header>

        {route.view !== "activity" && (
          <FilterBar
            filters={route.filters}
            onChange={setFilters}
            overview={overview}
            space={route.view === "space" ? space : undefined}
            mine={route.view === "mine"}
            knownTags={knownTags}
            activeView={activeView}
            modified={viewModified}
            onSave={() => setViewDialog({ kind: "save" })}
            onUpdate={updateActiveView}
            onClear={() => {
              setSearch("");
              navigate({ saved: undefined, filters: defaultFilters() });
            }}
          />
        )}

        {error && (
          <div className="banner error" onClick={() => setError(null)}>
            {error}
          </div>
        )}

        {route.view === "space" && space && <QuickAdd onAdd={quickAdd} placeholder={`Add a task to ${list?.name ?? space.name}…`} />}

        {route.view === "settings" && route.space ? (
          <SpaceSettings spaceKey={route.space} tick={tick} onChanged={refresh} onAuthRequired={onAuthRequired} />
        ) : overview && overview.spaces.length === 0 && route.view !== "activity" ? (
          <div className="empty">
            <h2>No spaces yet</h2>
            <p>Spaces group related work (a project, a product, an area). Agents can create them too.</p>
            <button className="btn primary" onClick={() => setModal({ kind: "space" })}>
              <Icon name="plus" size={14} /> Create a space
            </button>
          </div>
        ) : route.view === "activity" ? (
          <ActivityFeed tick={tick} actors={overview?.actors ?? []} openTask={(ref) => navigate({ task: ref })} />
        ) : route.mode === "board" ? (
          <Board tasks={tasks} space={route.view === "space" ? space : undefined} actors={overview?.actors ?? []} onOpen={(ref) => navigate({ task: ref })} onMove={moveTask} />
        ) : (
          <ListView tasks={tasks} space={route.view === "space" ? space : undefined} actors={overview?.actors ?? []} onOpen={(ref) => navigate({ task: ref })} />
        )}
      </main>

      {route.task && overview && (
        <TaskDrawer
          key={route.task}
          taskRef={route.task}
          overview={overview}
          tick={tick}
          onClose={() => navigate({ task: undefined })}
          onOpen={(ref) => navigate({ task: ref })}
          onChanged={refresh}
        />
      )}

      {viewDialog?.kind === "save" && (
        <SaveViewDialog
          spaceKey={route.view === "space" ? space?.key : undefined}
          summary={filterSummary()}
          onClose={() => setViewDialog(null)}
          onSave={saveView}
        />
      )}
      {viewDialog?.kind === "rename" && (
        <RenameViewDialog
          view={viewDialog.view}
          onClose={() => setViewDialog(null)}
          onRename={async (name) => {
            const v = await api.updateView(viewDialog.view.id, { name });
            setViews((vs) => vs.map((x) => (x.id === v.id ? v : x)));
            refresh();
          }}
        />
      )}
      {viewDialog?.kind === "delete" && (
        <DeleteViewDialog
          view={viewDialog.view}
          onClose={() => setViewDialog(null)}
          onDelete={async () => {
            await api.deleteView(viewDialog.view.id);
            setViews((vs) => vs.filter((x) => x.id !== viewDialog.view.id));
            if (route.saved === viewDialog.view.id) navigate({ saved: undefined });
            refresh();
          }}
        />
      )}

      {modal?.kind === "space" && (
        <Modal
          title="New space"
          fields={[
            { name: "name", label: "Name", placeholder: "Website" },
            { name: "key", label: "Key (task prefix, optional)", placeholder: "WEB" },
            { name: "description", label: "Description", placeholder: "What this space is for", multiline: true },
          ]}
          onClose={() => setModal(null)}
          onSubmit={async (v) => {
            const s = await api.createSpace({ name: v.name!, key: v.key || undefined, description: v.description || undefined });
            refresh();
            navigate({ view: "space", space: s.key, list: undefined });
          }}
        />
      )}
      {modal?.kind === "list" && (
        <Modal
          title={`New list in ${modal.space}`}
          fields={[{ name: "name", label: "Name", placeholder: "Sprint 1" }]}
          onClose={() => setModal(null)}
          onSubmit={async (v) => {
            const l = await api.createList({ space: modal.space, name: v.name! });
            refresh();
            navigate({ view: "space", space: modal.space, list: l.id });
          }}
        />
      )}
    </div>
  );
}
