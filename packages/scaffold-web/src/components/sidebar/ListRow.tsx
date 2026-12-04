import type { FolderDTO, ListDTO } from "../../api";
import { Icon } from "../../util";
import { ListMenu } from "./ListMenu";

interface Props {
  list: ListDTO;
  active: boolean;
  /** The space's folders, to offer as move targets. */
  folders: FolderDTO[];
  /** Indent under a folder heading. */
  inFolder?: boolean;
  onOpen: () => void;
  /** Move the list into a folder, or out of its folder with null (TASKER-15). */
  onMove: (list: ListDTO, folderId: string | null) => void;
  /** Make the list a milestone, or a plain list again (SCAFF-3). */
  onSetMilestone: (list: ListDTO, milestone: boolean) => void;
}

/** One list in the sidebar, with a list icon or, for a milestone, a flag (SCAFF-6), with a menu to make it one (or not) and to move it between folders. */
export function ListRow({ list, active, folders, inFolder, onOpen, onMove, onSetMilestone }: Props) {
  const targets = folders.filter((f) => f.id !== list.folder?.id);
  const cls = `nav-item list has-menu ${inFolder ? "in-folder" : ""} ${active ? "active" : ""} ${list.milestone ? "milestone-list" : ""}`;
  return (
    <div className={cls}>
      <button className="list-link" onClick={onOpen} title={list.milestone ? `Milestone ${list.name}` : undefined}>
        {list.milestone ? (
          <span className="milestone-flag" aria-label="Milestone">
            <Icon name="flag" size={13} />
          </span>
        ) : (
          <Icon name="list" size={13} />
        )}
        <span className="truncate">{list.name}</span>
        {!!list.open_tasks && <span className="count">{list.open_tasks}</span>}
      </button>
      <ListMenu list={list} targets={targets} onMove={onMove} onSetMilestone={onSetMilestone} />
    </div>
  );
}
