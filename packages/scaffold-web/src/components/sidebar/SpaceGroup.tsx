import type { ReactNode } from "react";
import type { CollectionDTO, ListDTO, Overview, ViewDTO } from "../../api";
import type { Route } from "../../route";
import { allLists } from "../../space-lists";
import { spaceTree } from "../../space-tree";
import type { FolderActions } from "./folder-actions";
import type { SidebarDocs } from "./sidebar-docs";
import { SpaceArchive } from "./SpaceArchive";
import { SpaceLists } from "./SpaceLists";
import { SpaceRow } from "./SpaceRow";

interface Props {
  space: Overview["spaces"][number];
  /** The space's collections (SCAFF-6). */
  collections: CollectionDTO[];
  /** Its saved views, each rendered by `viewItem`. */
  views: ViewDTO[];
  viewItem: (view: ViewDTO) => ReactNode;
  route: Route;
  /** Its board is shown. */
  boardActive: boolean;
  collapsed: boolean;
  onToggle: () => void;
  navigate: (r: Partial<Route>) => void;
  onNewList: (spaceKey: string, folder?: { id: string; name: string }) => void;
  onNewFolder: (spaceKey: string) => void;
  onMoveList: (list: ListDTO, folderId: string | null) => void;
  folderActions: FolderActions;
  docs: SidebarDocs;
}

/** One space in the sidebar: its row, then (unless collapsed) its tree of folders, lists and collections, its archive and its saved views. */
export function SpaceGroup({ space: s, collections, views, viewItem, route, boardActive, collapsed, onToggle, navigate, onNewList, onNewFolder, onMoveList, folderActions, docs }: Props) {
  // A space with one list and nothing else shows no tree; collections always do (SCAFF-6).
  const showTree = route.space === s.key || allLists(s).length > 1 || !!s.folders?.length || collections.length > 0;
  return (
    <div className="space-group">
      <SpaceRow
        space={s}
        active={boardActive}
        settings={route.view === "settings" && route.space === s.key}
        collapsed={collapsed}
        collapsible={showTree || views.length > 0}
        onToggle={onToggle}
        onOpen={() => navigate({ view: "space", space: s.key, list: undefined })}
        onNewList={() => onNewList(s.key)}
        onNewFolder={() => onNewFolder(s.key)}
        onNewCollection={() => docs.newCollection(s.key)}
        onSettings={() => navigate({ view: "settings", space: s.key, list: undefined })}
      />
      {!collapsed && showTree && (
        <SpaceLists
          tree={spaceTree(s, collections)}
          activeList={!route.saved && route.view === "space" && route.space === s.key ? route.list : undefined}
          onOpenList={(list) => navigate({ view: "space", space: s.key, list })}
          onMoveList={onMoveList}
          onNewList={(f) => onNewList(s.key, f)}
          onNewCollection={(f) => docs.newCollection(s.key, { id: f.id, name: f.name })}
          folderActions={folderActions}
          docs={docs}
        />
      )}
      {!collapsed && route.space === s.key && (!!s.folders || !!s.archived_lists) && <SpaceArchive space={s} actions={folderActions} />}
      {!collapsed && views.map(viewItem)}
    </div>
  );
}
