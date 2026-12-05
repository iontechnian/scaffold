import type { FolderDTO } from "../../api";
import { useDropdown } from "../../hooks/useDropdown";
import { Icon } from "../../util";
import type { FolderActions } from "./folder-actions";

/** The folder row's menu: rename or archive the folder (TASKER-44). Archived folders are restored from the space's Archived view. Escape closes it. */
export function FolderMenu({ folder, actions }: { folder: FolderDTO; actions: FolderActions }) {
  const dropdown = useDropdown();
  const run = (action: (f: FolderDTO) => void) => dropdown.run(() => action(folder));
  return (
    <details className="dropdown list-menu" ref={dropdown.ref} onKeyDown={dropdown.onKeyDown}>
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
