import { useEffect, useMemo, useState } from "react";
import { api, AuthRequired, type Overview, type SpaceDTO } from "./api";
import { ActivityFeed } from "./components/ActivityFeed";
import { Board } from "./components/Board";
import { FilterBar } from "./components/FilterBar";
import { ListView } from "./components/ListView";
import { QuickAdd } from "./components/QuickAdd";
import { Sidebar } from "./components/Sidebar";
import { SpaceSettings } from "./components/SpaceSettings";
import { TaskDrawer } from "./components/TaskDrawer";
import { TopBar } from "./components/workspace/TopBar";
import { WorkspaceDialogs, type ViewDialog, type WorkspaceModal } from "./components/workspace/WorkspaceDialogs";
import { defaultFilters } from "./filters";
import { useDrawerTask } from "./hooks/useDrawerTask";
import { useLiveTick } from "./hooks/useLiveTick";
import { useRoute } from "./hooks/useRoute";
import { useSavedViews } from "./hooks/useSavedViews";
import { useSearch } from "./hooks/useSearch";
import { useTasks } from "./hooks/useTasks";
import { Icon } from "./util";

/** The signed-in app: sidebar, top bar, filter bar, board/list/activity/settings, drawer and dialogs. */
export function Workspace({ onAuthRequired, onSignOut }: { onAuthRequired: () => void; onSignOut?: () => void }) {
  const { route, navigate, replaceRoute, setFilters, navigateClean } = useRoute();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useSearch(route.filters.text, (text) => setFilters({ text }));
  const [showSubtasks, setShowSubtasks] = useState(false);
  const [modal, setModal] = useState<WorkspaceModal>(null);
  const [tick, refresh] = useLiveTick();
  const [viewDialog, setViewDialog] = useState<ViewDialog>(null);
  const drawer = useDrawerTask(route.task, replaceRoute);

  useEffect(() => {
    api.overview().then(setOverview, (e) => (e instanceof AuthRequired ? onAuthRequired() : setError(String(e.message ?? e))));
  }, [tick]);

  const space: SpaceDTO | undefined = useMemo(
    () => (route.space ? overview?.spaces.find((s) => s.key === route.space) : undefined),
    [overview, route.space],
  );
  const list = space?.lists.find((l) => l.id === route.list);
  const inSpace = route.view === "space" ? space : undefined;

  const { tasks, loading, moveTask } = useTasks({ route, space, showSubtasks, tick, refresh, onAuthRequired, onError: setError });
  const saved = useSavedViews({ route, overview, space, list, tick, navigate, refresh, onError: setError });
  const knownTags = useMemo(() => [...new Set(tasks.flatMap((t) => t.tags))].sort(), [tasks]);

  const quickAdd = async (title: string) => {
    if (!route.space) return;
    const res = await api.createTasks({ space: route.space, list: route.list, tasks: [{ title }] });
    refresh();
    if (res.created[0]) navigate({ task: res.created[0].ref });
  };

  const openTask = (ref: string) => navigate({ task: ref });
  const actors = overview?.actors ?? [];

  return (
    <div className="app">
      <Sidebar
        overview={overview}
        route={route}
        navigate={navigateClean}
        onNewSpace={() => setModal({ kind: "space" })}
        onNewList={(s) => setModal({ kind: "list", space: s })}
        onSignOut={onSignOut}
        views={saved.views}
        onOpenView={saved.openView}
        onRenameView={(view) => setViewDialog({ kind: "rename", view })}
        onDeleteView={(view) => setViewDialog({ kind: "delete", view })}
      />
      <main className="main">
        <TopBar
          route={route}
          space={space}
          list={list}
          activeView={saved.activeView}
          viewModified={saved.viewModified}
          loading={loading}
          search={search}
          onSearch={setSearch}
          showSubtasks={showSubtasks}
          onShowSubtasks={setShowSubtasks}
          navigate={navigate}
        />

        {route.view !== "activity" && (
          <FilterBar
            filters={route.filters}
            onChange={setFilters}
            overview={overview}
            space={inSpace}
            mine={route.view === "mine"}
            knownTags={knownTags}
            activeView={saved.activeView}
            modified={saved.viewModified}
            onSave={() => setViewDialog({ kind: "save" })}
            onUpdate={saved.updateActiveView}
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
          <ActivityFeed tick={tick} actors={actors} openTask={openTask} />
        ) : route.mode === "board" ? (
          <Board tasks={tasks} space={inSpace} actors={actors} onOpen={openTask} onMove={moveTask} />
        ) : (
          <ListView tasks={tasks} space={inSpace} actors={actors} onOpen={openTask} />
        )}
      </main>

      {drawer.taskRef && overview && (
        <TaskDrawer key={drawer.taskRef} taskRef={drawer.taskRef} overview={overview} tick={tick} onClose={() => navigate({ task: undefined })} onOpen={openTask} onResolved={drawer.onResolved} onChanged={refresh} />
      )}

      <WorkspaceDialogs
        viewDialog={viewDialog}
        onCloseViewDialog={() => setViewDialog(null)}
        modal={modal}
        onCloseModal={() => setModal(null)}
        spaceKey={inSpace?.key}
        filterSummary={saved.filterSummary}
        saveView={saved.saveView}
        renameView={saved.renameView}
        deleteView={saved.deleteView}
        navigate={navigate}
        refresh={refresh}
      />
    </div>
  );
}
