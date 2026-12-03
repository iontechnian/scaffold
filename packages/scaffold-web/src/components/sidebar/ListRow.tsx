import { useEffect, useRef } from "react";
import type { FolderDTO, ListDTO } from "../../api";
import { Icon } from "../../util";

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
}

/** One list in the sidebar; with folders in the space, a small menu moves it into or out of one. */
export function ListRow({ list, active, folders, inFolder, onOpen, onMove }: Props) {
  const targets = folders.filter((f) => f.id !== list.folder?.id);
  const cls = `nav-item list ${inFolder ? "in-folder" : ""} ${active ? "active" : ""}`;
  const label = (
    <>
      <span className="truncate">{list.name}</span>
      {!!list.open_tasks && <span className="count">{list.open_tasks}</span>}
    </>
  );
  // A space without folders keeps the plain row it always had.
  if (!targets.length && !list.folder) {
    return (
      <button className={cls} onClick={onOpen}>
        {label}
      </button>
    );
  }
  return (
    <div className={`${cls} has-menu`}>
      <button className="list-link" onClick={onOpen}>
        {label}
      </button>
      <ListMenu list={list} targets={targets} onMove={onMove} />
    </div>
  );
}

function ListMenu({ list, targets, onMove }: { list: ListDTO; targets: FolderDTO[]; onMove: Props["onMove"] }) {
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
