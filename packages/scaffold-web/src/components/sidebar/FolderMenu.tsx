import { useEffect, useRef } from "react";
import type { FolderDTO } from "../../api";
import { Icon } from "../../util";
import type { FolderActions } from "./folder-actions";

/** The folder row's menu: rename or archive the folder (TASKER-44). Archived folders are restored from the space's Archived view. */
export function FolderMenu({ folder, actions }: { folder: FolderDTO; actions: FolderActions }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false;
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const run = (action: (f: FolderDTO) => void) => {
    if (ref.current) ref.current.open = false;
    action(folder);
  };
  return (
    <details className="dropdown list-menu" ref={ref}>
      <summary className="icon-btn reveal" title="Folder actions" aria-label={`Folder actions for ${folder.name}`}>
        <Icon name="more" size={13} />
      </summary>
      <div className="menu" role="menu">
        <button className="menu-item" role="menuitem" onClick={() => run(actions.rename)}>
          <Icon name="edit" size={13} /> Rename
        </button>
        <button className="menu-item" role="menuitem" title="Hide the folder and its lists; restore it from Archived" onClick={() => run(actions.archive)}>
          <Icon name="archive" size={13} /> Archive
        </button>
      </div>
    </details>
  );
}
