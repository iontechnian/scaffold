import type { CollectionDTO, ListDTO, Overview, ViewDTO } from "../../api";
import type { Route } from "../../route";
import { groupCollections } from "../../space-tree";
import { Icon } from "../../util";
import { ArchivedSpaces } from "./ArchivedSpaces";
import type { FolderActions } from "./folder-actions";
import { NoSpaceGroup } from "./NoSpaceGroup";
import type { SidebarDocs } from "./sidebar-docs";
import { SpaceGroup } from "./SpaceGroup";
import { useCollapsedSpaces } from "./useCollapsedSpaces";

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
  /** Every collection (null while loading), shown in its space's tree or under "No space" (SCAFF-6). */
  collections: CollectionDTO[] | null;
  docs: SidebarDocs;
}

/** The sidebar's navigation: the task views and All docs, saved views, and spaces with their folders, lists and collections (SCAFF-6). */
export function TasksNav({ overview, route, navigate, onNewSpace, onNewList, onNewFolder, onMoveList, folderActions, views, onOpenView, onRenameView, onDeleteView, collections, docs }: Props) {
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
  const spaces = overview?.spaces ?? [];
  const collapse = useCollapsedSpaces(overview?.spaces, route, views, collections ?? []);
  const grouped = groupCollections(spaces, collections ?? []);
  const docsHome = route.view === "docs" && !route.collection && !route.doc && !route.asset;
  const allLabel = collapse.allCollapsed ? "Expand all spaces" : "Collapse all spaces";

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
        <button className={`nav-item ${docsHome ? "active" : ""}`} onClick={() => navigate({ view: "docs", collection: undefined, doc: undefined, section: undefined, asset: undefined, task: undefined })}>
          <Icon name="book" /> All docs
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
        <span className="nav-heading-actions">
          {spaces.length > 0 && (
            <button className="icon-btn" title={allLabel} aria-label={allLabel} onClick={collapse.toggleAll}>
              <Icon name={collapse.allCollapsed ? "expand-all" : "collapse-all"} size={14} />
            </button>
          )}
          <button className="icon-btn" title="New space" onClick={onNewSpace}>
            <Icon name="plus" size={14} />
          </button>
        </span>
      </div>
      <nav className="nav spaces">
        {spaces.map((s) => (
          <SpaceGroup
            key={s.id}
            space={s}
            collections={grouped.bySpace.get(s.key.toUpperCase()) ?? []}
            views={views.filter((v) => v.space === s.key)}
            viewItem={viewItem}
            route={route}
            boardActive={!!active("space", s.key, undefined)}
            collapsed={collapse.isCollapsed(s.id)}
            onToggle={() => collapse.toggle(s.id)}
            navigate={navigate}
            onNewList={onNewList}
            onNewFolder={onNewFolder}
            onMoveList={onMoveList}
            folderActions={folderActions}
            docs={docs}
          />
        ))}
        {overview && <NoSpaceGroup collections={grouped.noSpace} docs={docs} />}
        <ArchivedSpaces overview={overview} route={route} navigate={navigate} />
      </nav>
    </>
  );
}
