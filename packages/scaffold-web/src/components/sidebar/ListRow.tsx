import type { FolderDTO, ListDTO } from "../../api";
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
