import { type ReactNode, useState } from "react";
import type { FolderDTO } from "../../api";
import type { TreeFolder, TreeLeaf } from "../../space-tree";
import { Icon } from "../../util";
import { AddMenu } from "./AddMenu";
import { readCollapsed, writeCollapsed } from "./collapsed-folders";
import type { FolderActions } from "./folder-actions";
import { FolderMenu } from "./FolderMenu";

interface Props {
  entry: TreeFolder;
  /** Whether a leaf is what the main area shows (the open list or collection), which keeps the folder open. */
  isActive: (leaf: TreeLeaf) => boolean;
  renderLeaf: (leaf: TreeLeaf) => ReactNode;
  onNewList: (folder: FolderDTO) => void;
  onNewCollection: (folder: FolderDTO) => void;
  actions: FolderActions;
}

/** A collapsible folder in the sidebar with its lists and collections (TASKER-15, SCAFF-6). It stays open while one of them is shown. */
export function FolderGroup({ entry: { folder, leaves }, isActive, renderLeaf, onNewList, onNewCollection, actions }: Props) {
  const [collapsed, setCollapsed] = useState(() => readCollapsed().has(folder.id));
  const open = !collapsed || leaves.some(isActive);
  const toggle = () => {
    const ids = readCollapsed();
    if (collapsed) ids.delete(folder.id);
    else ids.add(folder.id);
    writeCollapsed(ids);
    setCollapsed(!collapsed);
  };
  const openTasks = folder.lists.reduce((n, l) => n + (l.open_tasks ?? 0), 0);
  return (
    <>
      <div className={`nav-item folder ${open ? "open" : ""}`}>
        <button className="list-link" onClick={toggle} aria-expanded={open} title={folder.description ?? undefined}>
          <span className="folder-chevron">
            <Icon name="chevron" size={12} />
          </span>
          <Icon name="folder" size={13} />
          <span className="truncate">{folder.name}</span>
          {!open && openTasks > 0 && <span className="count">{openTasks}</span>}
        </button>
        <AddMenu
          title={`Add to ${folder.name}`}
          items={[
            { label: "New list", icon: "list", onClick: () => onNewList(folder) },
            { label: "New collection", icon: "book", onClick: () => onNewCollection(folder) },
          ]}
        />
        <FolderMenu folder={folder} actions={actions} />
      </div>
      {open && leaves.map(renderLeaf)}
      {open && !leaves.length && <div className="nav-empty in-folder">Empty</div>}
    </>
  );
}
