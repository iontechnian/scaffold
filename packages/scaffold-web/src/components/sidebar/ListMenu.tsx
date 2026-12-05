import type { FolderDTO, ListDTO } from "../../api";
import { useDropdown } from "../../hooks/useDropdown";
import { Icon } from "../../util";

interface Props {
  list: ListDTO;
  /** The folders the list can move into. */
  targets: FolderDTO[];
  onMove: (list: ListDTO, folderId: string | null) => void;
  /** Make the list a milestone, or a plain list again (SCAFF-3). */
  onSetMilestone: (list: ListDTO, milestone: boolean) => void;
}

/** The list row's menu: make it a milestone or a plain list (SCAFF-3), move it into one of `targets` or out of its folder (TASKER-15). Escape closes it. */
export function ListMenu({ list, targets, onMove, onSetMilestone }: Props) {
  const { ref, onKeyDown, run } = useDropdown();
  return (
    <details className="dropdown list-menu" ref={ref} onKeyDown={onKeyDown}>
      <summary className="icon-btn reveal" title="List actions" aria-label={`Actions for list ${list.name}`}>
        <Icon name="more" size={13} />
      </summary>
      <div className="menu" role="menu">
        <button className="menu-item" role="menuitem" onClick={() => run(() => onSetMilestone(list, !list.milestone))}>
          <Icon name={list.milestone ? "list" : "flag"} size={13} /> {list.milestone ? "Make plain list" : "Make milestone"}
        </button>
        {targets.map((f) => (
          <button key={f.id} className="menu-item" role="menuitem" onClick={() => run(() => onMove(list, f.id))}>
            <Icon name="folder" size={13} /> Move to {f.name}
          </button>
        ))}
        {list.folder && (
          <button className="menu-item" role="menuitem" onClick={() => run(() => onMove(list, null))}>
            <Icon name="up" size={13} /> Move out of {list.folder.name}
          </button>
        )}
      </div>
    </details>
  );
}
