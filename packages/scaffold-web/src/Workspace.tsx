import { useEffect, useMemo, useState } from "react";
import { api, AuthRequired, type Overview, type SpaceDTO } from "./api";
import { failureMessage } from "./api-failure";
import { DocsDialogs } from "./components/docs/DocsDialogs";
import { DocsMain } from "./components/docs/DocsMain";
import { FilterBar } from "./components/FilterBar";
import { GitHubPage } from "./components/github/GitHubPage";
import { QuickAdd } from "./components/QuickAdd";
import { RunnersPage } from "./components/runners/RunnersPage";
import { Sidebar } from "./components/Sidebar";
import { folderActions } from "./components/sidebar/folder-actions";
import { TasksNav } from "./components/sidebar/TasksNav";
import { TaskDrawer } from "./components/TaskDrawer";
import { TokensPage } from "./components/tokens/TokensPage";
import { UsersPage } from "./components/users/UsersPage";
import { CliLoginPage } from "./components/cli-login/CliLoginPage";
import { TaskContent } from "./components/workspace/TaskContent";
import { TopBar } from "./components/workspace/TopBar";
import { WorkspaceDialogs, type ViewDialog, type WorkspaceModal } from "./components/workspace/WorkspaceDialogs";
import { defaultFilters } from "./filters";
import { useCollections } from "./hooks/useCollections";
import { useDocTree } from "./hooks/useDocTree";
import { useDrawerTask } from "./hooks/useDrawerTask";
import { useLinkTargets } from "./hooks/useLinkTargets";
import { useLiveTick } from "./hooks/useLiveTick";
import { useRoute } from "./hooks/useRoute";
import { useSavedViews } from "./hooks/useSavedViews";
import { useSearch } from "./hooks/useSearch";
import { useSidebarDocs } from "./hooks/useSidebarDocs";
import { useTasks } from "./hooks/useTasks";
import { allLists } from "./space-lists";

/** The signed-in app: sidebar (spaces with their lists and collections), then Access tokens, Users, Docs or the tasks' top bar, filter bar and board/list/activity/settings, the drawer and dialogs. */
export function Workspace({ onAuthRequired, onSignOut }: { onAuthRequired: () => void; onSignOut?: () => Promise<void> }) {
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
  const list = allLists(space).find((l) => l.id === route.list);
  const inSpace = route.view === "space" ? space : undefined;
  useLinkTargets(route, overview, replaceRoute); // a list:// or folder:// link opened by name, or by id without its space

  const { tasks, loading, moveTask } = useTasks({ route, space, showSubtasks, tick, refresh, onAuthRequired, onError: setError });
  const saved = useSavedViews({ route, overview, space, list, tick, navigate, refresh, onError: setError });
  // Every collection (each sits in its space's tree, SCAFF-6) and the open collection's tree, loaded once here for the sidebar and the main area.
  const collections = useCollections(tick, setError, onAuthRequired);
  const [showArchivedDocs, setShowArchivedDocs] = useState(false);
  const docTree = useDocTree(route.view === "docs" ? route.collection : undefined, showArchivedDocs, tick, setError, onAuthRequired);
  const sidebarDocs = useSidebarDocs({ route, tree: docTree, navigate: navigateClean, onChanged: refresh, onError: setError, onAuthRequired, admin: overview?.you.role === "admin", showArchived: showArchivedDocs, setShowArchived: setShowArchivedDocs });
  const knownTags = useMemo(() => [...new Set(tasks.flatMap((t) => t.tags))].sort(), [tasks]);

  const quickAdd = async (title: string) => {
    if (!route.space) return;
    const res = await api.createTasks({ space: route.space, list: route.list, tasks: [{ title }] });
    refresh();
    if (res.created[0]) navigate({ task: res.created[0].ref });
  };

  const openTask = (ref: string) => navigate({ task: ref });
  // A sidebar action that failed: sign-in on an expired session, else the server's message and hint in the banner.
  const fail = (e: unknown) => {
    const message = failureMessage(e, onAuthRequired);
    if (message) setError(message);
  };
  const banner = error && <div className="banner error" onClick={() => setError(null)}>{error}</div>;

  return (
    <div className="app">
      <Sidebar overview={overview} route={route} navigate={navigateClean} onSignOut={onSignOut} onAuthRequired={onAuthRequired}>
        <TasksNav
          overview={overview}
          route={route}
          navigate={navigateClean}
          onNewSpace={() => setModal({ kind: "space" })}
          onNewList={(s, folder) => setModal({ kind: "list", space: s, folder })}
          onNewFolder={(s) => setModal({ kind: "folder", space: s })}
          onMoveList={(l, folder) => api.updateList(l.id, { folder }).then(refresh, fail)}
          folderActions={folderActions((folder) => setModal({ kind: "rename-folder", folder }), refresh, fail)}
          views={saved.views}
          onOpenView={saved.openView}
          onRenameView={(view) => setViewDialog({ kind: "rename", view })}
          onDeleteView={(view) => setViewDialog({ kind: "delete", view })}
          collections={collections}
          docs={sidebarDocs.docs}
        />
      </Sidebar>
      <main className="main">
        {route.view === "tokens" ? (
          <>
            {banner}
            <TokensPage you={overview?.you} tick={tick} onAuthRequired={onAuthRequired} />
          </>
        ) : route.view === "users" ? (
          <>
            {banner}
            <UsersPage you={overview?.you} tick={tick} onAuthRequired={onAuthRequired} />
          </>
        ) : route.view === "github" ? (
          <>
            {banner}
            <GitHubPage you={overview?.you} tick={tick} onAuthRequired={onAuthRequired} />
          </>
        ) : route.view === "cli-login" ? (
          <>
            {banner}
            <CliLoginPage you={overview?.you} code={route.code} onAuthRequired={onAuthRequired} />
          </>
        ) : route.view === "runners" ? (
          <>
            {banner}
            <RunnersPage you={overview?.you} spaces={overview?.spaces ?? []} selected={route.runner} onSelect={(runner) => navigate({ runner })} onOpenTask={openTask} tick={tick} onAuthRequired={onAuthRequired} />
          </>
        ) : route.view === "docs" ? (
          <>
            {banner}
            <DocsMain collections={collections} tree={docTree} route={route} navigate={navigate} replaceRoute={replaceRoute} tick={tick} onAuthRequired={onAuthRequired} onNewCollection={() => sidebarDocs.docs.newCollection()} onChanged={refresh} onError={setError} docActions={sidebarDocs.docs.docActions} />
          </>
        ) : (
          <>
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
                listOpen={!!route.list}
                mine={route.view === "mine"}
                knownTags={knownTags}
                activeView={saved.activeView}
                modified={saved.viewModified}
                onSave={() => setViewDialog({ kind: "save" })}
                onUpdate={saved.updateActiveView}
                onClear={() => { setSearch(""); navigate({ saved: undefined, filters: defaultFilters() }); }}
              />
            )}

            {banner}

            {route.view === "space" && space && <QuickAdd onAdd={quickAdd} placeholder={`Add a task to ${list?.name ?? space.name}…`} />}

            <TaskContent route={route} overview={overview} space={inSpace} tasks={tasks} tick={tick} refresh={refresh} onAuthRequired={onAuthRequired} onCreateSpace={() => setModal({ kind: "space" })} openTask={openTask} moveTask={moveTask} />
          </>
        )}
      </main>

      {drawer.taskRef && overview && (
        <TaskDrawer key={drawer.taskRef} taskRef={drawer.taskRef} overview={overview} tick={tick} onClose={() => navigate({ task: undefined })} onOpen={openTask} onResolved={drawer.onResolved} onChanged={refresh} onAuthRequired={onAuthRequired} />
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
        onAuthRequired={onAuthRequired}
      />
      <DocsDialogs modal={sidebarDocs.modal} onClose={sidebarDocs.closeModal} navigate={navigate} onChanged={refresh} spaces={overview?.spaces ?? []} onAuthRequired={onAuthRequired} onDocRemoved={sidebarDocs.docRemoved} />
    </div>
  );
}
