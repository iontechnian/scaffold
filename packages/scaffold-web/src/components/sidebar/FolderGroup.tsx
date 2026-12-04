import { useState } from "react";
import type { FolderDTO, ListDTO } from "../../api";
import { Icon } from "../../util";
import { readCollapsed, writeCollapsed } from "./collapsed-folders";
import type { FolderActions } from "./folder-actions";
import { FolderMenu } from "./FolderMenu";
import { ListRow } from "./ListRow";

interface Props {
  folder: FolderDTO;
  folders: FolderDTO[];
  activeList: string | undefined;
  onOpenList: (listId: string) => void;
  onMove: (list: ListDTO, folderId: string | null) => void;
  onNewList: (folder: FolderDTO) => void;
  actions: FolderActions;
}

/** A collapsible folder in the sidebar with its lists (TASKER-15). It stays open while one of its lists is shown. */
export function FolderGroup({ folder, folders, activeList, onOpenList, onMove, onNewList, actions }: Props) {
  const [collapsed, setCollapsed] = useState(() => readCollapsed().has(folder.id));
  const holdsActive = folder.lists.some((l) => l.id === activeList);
  const open = !collapsed || holdsActive;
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
          <Icon name="folder" size={14} />
          <span className="truncate">{folder.name}</span>
          {!open && openTasks > 0 && <span className="count">{openTasks}</span>}
        </button>
        <button className="icon-btn reveal" title="New list in this folder" aria-label={`New list in ${folder.name}`} onClick={() => onNewList(folder)}>
          <Icon name="plus" size={13} />
        </button>
        <FolderMenu folder={folder} actions={actions} />
      </div>
      {open &&
        folder.lists.map((l) => (
          <ListRow key={l.id} list={l} inFolder active={activeList === l.id} folders={folders} onOpen={() => onOpenList(l.id)} onMove={onMove} onSetMilestone={actions.setMilestone} />
        ))}
      {open && !folder.lists.length && <div className="nav-empty in-folder">No lists yet</div>}
    </>
  );
}
