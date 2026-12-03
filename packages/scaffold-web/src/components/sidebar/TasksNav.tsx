import type { ListDTO, Overview, ViewDTO } from "../../api";
import type { Route } from "../../route";
import { Icon } from "../../util";
import { allLists } from "../../space-lists";
import { ArchivedSpaces } from "./ArchivedSpaces";
import type { FolderActions } from "./folder-actions";
import { SpaceArchive } from "./SpaceArchive";
import { SpaceLists } from "./SpaceLists";

interface Props {
  overview: Overview | null;
  route: Route;
  navigate: (r: Partial<Route>) => void;
  onNewSpace: () => void;
  onNewList: (spaceKey: string, folder?: { id: string; name: string }) => void;
  onNewFolder: (spaceKey: string) => void;
  /** Move a list into a folder, or out of one with null (TASKER-15). */
  onMoveList: (list: ListDTO, folderId: string | null) => void;
  /** Rename, archive and restore folders, restore lists (TASKER-44). */
  folderActions: FolderActions;
  /** Saved views (TASKER-6), shared by everyone on the instance. */
  views: ViewDTO[];
  onOpenView: (view: ViewDTO) => void;
  onRenameView: (view: ViewDTO) => void;
  onDeleteView: (view: ViewDTO) => void;
}

/** The Tasks section of the sidebar: the task views, saved views, and spaces with their lists. */
export function TasksNav({ overview, route, navigate, onNewSpace, onNewList, onNewFolder, onMoveList, folderActions, views, onOpenView, onRenameView, onDeleteView }: Props) {
  const active = (v: Route["view"], space?: string, list?: string) =>
    !route.saved && route.view === v && (v !== "space" || (route.space === space && route.list === list)) ? "active" : "";
  const viewItem = (v: ViewDTO) => (
    <div key={v.id} className={`nav-item view ${route.saved === v.id ? "active" : ""}`}>
      <button className="space-link" onClick={() => onOpenView(v)} title={`Saved view: ${v.name}`}>
        <Icon name="filter" size={13} />
        <span className="truncate">{v.name}</span>
      </button>
      <button className="icon-btn reveal" title="Rename view" aria-label={`Rename view ${v.name}`} onClick={() => onRenameView(v)}>
        <Icon name="edit" size={13} />
      </button>
      <button className="icon-btn reveal" title="Delete view" aria-label={`Delete view ${v.name}`} onClick={() => onDeleteView(v)}>
        <Icon name="trash" size={13} />
      </button>
    </div>
  );
  const instanceViews = views.filter((v) => !v.space);

  return (
    <>
      <nav className="nav">
        <button className={`nav-item ${active("all")}`} onClick={() => navigate({ view: "all", space: undefined, list: undefined })}>
          <Icon name="grid" /> All tasks
        </button>
        <button className={`nav-item ${active("mine")}`} onClick={() => navigate({ view: "mine", space: undefined, list: undefined })}>
          <Icon name="user" /> My tasks
          {!!overview?.your_open_tasks.length && <span className="count">{overview.your_open_tasks.length}</span>}
        </button>
        <button className={`nav-item ${active("activity")}`} onClick={() => navigate({ view: "activity", space: undefined, list: undefined })}>
          <Icon name="activity" /> Activity
        </button>
      </nav>

      {instanceViews.length > 0 && (
        <>
          <div className="nav-heading">
            <span>Views</span>
          </div>
          <nav className="nav views">{instanceViews.map(viewItem)}</nav>
        </>
      )}

      <div className="nav-heading">
        <span>Spaces</span>
        <button className="icon-btn" title="New space" onClick={onNewSpace}>
          <Icon name="plus" size={14} />
        </button>
      </div>
      <nav className="nav spaces">
        {overview?.spaces.map((s) => {
          const open = Object.entries(s.task_counts)
            .filter(([c]) => c !== "done" && c !== "cancelled")
            .reduce((n, [, v]) => n + (v ?? 0), 0);
          return (
            <div key={s.id} className="space-group">
              <div className={`nav-item space ${active("space", s.key, undefined)}`}>
                <button className="space-link" onClick={() => navigate({ view: "space", space: s.key, list: undefined })}>
                  <span className="space-badge">{s.key.slice(0, 2)}</span>
                  <span className="truncate">{s.name}</span>
                </button>
                {open > 0 && <span className="count">{open}</span>}
                <button className="icon-btn reveal" title="New list" onClick={() => onNewList(s.key)}>
                  <Icon name="plus" size={13} />
                </button>
                <button className="icon-btn reveal folder-add" title="New folder" aria-label={`New folder in ${s.name}`} onClick={() => onNewFolder(s.key)}>
                  <Icon name="folder" size={13} />
                </button>
                <button
                  className={`icon-btn ${route.view === "settings" && route.space === s.key ? "on" : "reveal"}`}
                  title="Space settings"
                  onClick={() => navigate({ view: "settings", space: s.key, list: undefined })}
                >
                  <Icon name="gear" size={13} />
                </button>
              </div>
              {(route.space === s.key || allLists(s).length > 1 || !!s.folders?.length) && (
                <SpaceLists
                  space={s}
                  activeList={!route.saved && route.view === "space" && route.space === s.key ? route.list : undefined}
                  onOpenList={(list) => navigate({ view: "space", space: s.key, list })}
                  onMoveList={onMoveList}
                  onNewList={(f) => onNewList(s.key, f)}
                  folderActions={folderActions}
                />
              )}
              {route.space === s.key && (!!s.folders || !!s.archived_lists) && <SpaceArchive space={s} actions={folderActions} />}
              {views.filter((v) => v.space === s.key).map(viewItem)}
            </div>
          );
        })}
        <ArchivedSpaces overview={overview} route={route} navigate={navigate} />
      </nav>

    </>
  );
}
