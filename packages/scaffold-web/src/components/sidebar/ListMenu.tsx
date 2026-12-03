import { useEffect, useRef } from "react";
import type { FolderDTO, ListDTO } from "../../api";
import { Icon } from "../../util";

interface Props {
  list: ListDTO;
  /** The folders the list can move into. */
  targets: FolderDTO[];
  onMove: (list: ListDTO, folderId: string | null) => void;
}

/** The list row's menu: move the list into one of `targets`, or out of its folder (TASKER-15). */
export function ListMenu({ list, targets, onMove }: Props) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false;
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const move = (folderId: string | null) => {
    if (ref.current) ref.current.open = false;
    onMove(list, folderId);
  };
  return (
    <details className="dropdown list-menu" ref={ref}>
      <summary className="icon-btn reveal" title="Move list" aria-label={`Move list ${list.name}`}>
        <Icon name="more" size={13} />
      </summary>
      <div className="menu" role="menu">
        {targets.map((f) => (
          <button key={f.id} className="menu-item" role="menuitem" onClick={() => move(f.id)}>
            <Icon name="folder" size={13} /> Move to {f.name}
          </button>
        ))}
        {list.folder && (
          <button className="menu-item" role="menuitem" onClick={() => move(null)}>
            <Icon name="up" size={13} /> Move out of {list.folder.name}
          </button>
        )}
      </div>
    </details>
  );
}
