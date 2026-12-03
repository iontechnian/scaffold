import { type ReactNode, useEffect, useState } from "react";
import { api, type FolderDTO, type ListDTO, type SpaceDTO } from "../../api";
import { Icon } from "../../util";
import type { FolderActions } from "./folder-actions";

/**
 * A space's "Archived" toggle and, when open, its archived folders and lists, each with Restore
 * (TASKER-44). Shown only for spaces with folders or archived lists, so other spaces look unchanged.
 */
export function SpaceArchive({ space, actions }: { space: SpaceDTO; actions: FolderActions }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<{ folders: FolderDTO[]; lists: ListDTO[] } | null>(null);
  // `space` is a new object after every overview refresh, so a restore here (or elsewhere) refetches.
  // A newer fetch supersedes an older one still in flight, so a late answer can't show stale items.
  useEffect(() => {
    if (!open) return;
    let ignore = false;
    Promise.all([space.folders ? api.folders(space.key, true) : Promise.resolve([]), api.lists(space.key, true)]).then(
      ([folders, lists]) => !ignore && setItems({ folders, lists }),
      () => !ignore && setItems({ folders: [], lists: [] }),
    );
    return () => {
      ignore = true;
    };
  }, [open, space]);

  const archivedFolder = new Set(items?.folders.map((f) => f.id));
  const restore = (title: string, onClick: () => void) => (
    <button className="btn small restore" title={title} aria-label={title} onClick={onClick}>
      Restore
    </button>
  );
  const label = space.folders ? "Archived folders and lists" : "Archived lists";
  return (
    <>
      <button className="nav-item archived-toggle in-space" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Icon name="archive" size={13} /> {open ? "Hide archived" : label}
      </button>
      {open && items && !items.folders.length && !items.lists.length && <div className="nav-empty in-folder">None</div>}
      {open &&
        items?.folders.map((f) => (
          <div key={f.id} className="nav-item archived-row">
            <Icon name="folder" size={13} />
            <span className="truncate" title={[f.description, f.lists.length === 1 ? "1 list" : `${f.lists.length} lists`].filter(Boolean).join(" · ")}>
              {f.name}
            </span>
            {restore(`Restore folder ${f.name}`, () => actions.restore(f))}
          </div>
        ))}
      {open && items?.lists.map((l) => <ArchivedList key={l.id} list={l} folderArchived={!!l.folder && archivedFolder.has(l.folder.id)} restore={restore} actions={actions} />)}
    </>
  );
}

/** An archived list. If its folder is archived too, Restore also moves it out of the folder, or it would stay hidden. */
function ArchivedList({ list: l, folderArchived, restore, actions }: { list: ListDTO; folderArchived: boolean; restore: (title: string, onClick: () => void) => ReactNode; actions: FolderActions }) {
  return (
    <div className="nav-item archived-row">
      <Icon name="list" size={13} />
      <span className="archived-name" title={folderArchived ? `${l.folder!.name} / ${l.name}: the folder is archived too, so restoring moves the list out of it` : l.folder ? `${l.folder.name} / ${l.name}` : undefined}>
        <span className="truncate">{l.folder && !folderArchived ? `${l.folder.name} / ${l.name}` : l.name}</span>
        {folderArchived && <span className="archived-note truncate">leaves {l.folder!.name}</span>}
      </span>
      {restore(folderArchived ? `Restore list ${l.name} and move it out of archived folder ${l.folder!.name}` : `Restore list ${l.name}`, () => actions.restoreList(l, folderArchived))}
    </div>
  );
}
