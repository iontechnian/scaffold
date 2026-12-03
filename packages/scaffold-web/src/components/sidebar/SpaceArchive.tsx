import { useEffect, useState } from "react";
import { api, type FolderDTO, type ListDTO, type SpaceDTO } from "../../api";
import { Icon } from "../../util";
import type { FolderActions } from "./folder-actions";

/**
 * A space's "Archived" toggle and, when open, its archived folders and lists, each with Restore
 * (TASKER-44). Shown only for spaces with folders, so a space without any looks unchanged.
 */
export function SpaceArchive({ space, actions }: { space: SpaceDTO; actions: FolderActions }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<{ folders: FolderDTO[]; lists: ListDTO[] } | null>(null);
  // `space` is a new object after every overview refresh, so a restore here (or elsewhere) refetches.
  useEffect(() => {
    if (!open) return;
    Promise.all([api.folders(space.key, true), api.lists(space.key, true)]).then(
      ([folders, lists]) => setItems({ folders, lists }),
      () => setItems({ folders: [], lists: [] }),
    );
  }, [open, space]);

  const archivedFolder = new Set(items?.folders.map((f) => f.id));
  const restore = (label: string, onClick: () => void) => (
    <button className="btn small restore" title={`Restore ${label}`} aria-label={`Restore ${label}`} onClick={onClick}>
      Restore
    </button>
  );
  return (
    <>
      <button className="nav-item archived-toggle in-space" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Icon name="archive" size={13} /> {open ? "Hide archived" : "Archived folders and lists"}
      </button>
      {open && items && !items.folders.length && !items.lists.length && <div className="nav-empty in-folder">None</div>}
      {open &&
        items?.folders.map((f) => (
          <div key={f.id} className="nav-item archived-row">
            <Icon name="folder" size={13} />
            <span className="truncate" title={[f.description, f.lists.length === 1 ? "1 list" : `${f.lists.length} lists`].filter(Boolean).join(" · ")}>
              {f.name}
            </span>
            {restore(`folder ${f.name}`, () => actions.restore(f))}
          </div>
        ))}
      {open &&
        items?.lists.map((l) => (
          <div key={l.id} className="nav-item archived-row" title={l.folder && archivedFolder.has(l.folder.id) ? `Its folder ${l.folder.name} is archived too` : undefined}>
            <Icon name="list" size={13} />
            <span className="truncate">{l.folder ? `${l.folder.name} / ${l.name}` : l.name}</span>
            {restore(`list ${l.name}`, () => actions.restoreList(l))}
          </div>
        ))}
    </>
  );
}
