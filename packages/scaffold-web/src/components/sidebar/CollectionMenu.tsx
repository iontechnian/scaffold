import type { CollectionDTO, FolderDTO } from "../../api";
import { folderMoves, toFolder, toSpace } from "../../collection-moves";
import { useDropdown } from "../../hooks/useDropdown";
import { Icon } from "../../util";
import type { SidebarDocs } from "./sidebar-docs";

interface Props {
  collection: CollectionDTO;
  /** The open folders of the collection's space (none in "No space"). */
  folders: FolderDTO[];
  docs: SidebarDocs;
}

/**
 * The collection row's menu (SCAFF-7), like a list's: rename; move into another folder of its space or
 * out of its folder; move to another space (a dialog, which can also pick a folder there) or out of
 * every space; archive. Escape closes it.
 */
export function CollectionMenu({ collection: c, folders, docs }: Props) {
  const { ref, onKeyDown, run } = useDropdown();
  const { current, into } = folderMoves(c, folders);
  const item = (key: string, icon: string, label: string, fn: () => void, title?: string) => (
    <button key={key} className="menu-item" role="menuitem" title={title} onClick={() => run(fn)}>
      <Icon name={icon} size={13} /> {label}
    </button>
  );
  return (
    <details className="dropdown list-menu" ref={ref} onKeyDown={onKeyDown}>
      <summary className="icon-btn reveal" title="Collection actions" aria-label={`Actions for collection ${c.name}`}>
        <Icon name="more" size={13} />
      </summary>
      <div className="menu" role="menu">
        {item("rename", "edit", "Rename", () => docs.renameCollection(c))}
        {into.map((f) => item(f.id, "folder", `Move to ${f.name}`, () => docs.moveCollection(c, toFolder(f))))}
        {current && item("out", "up", `Move out of ${current.name}`, () => docs.moveCollection(c, toFolder(null)))}
        {item("space", "grid", c.space ? "Move to another space…" : "Move to a space…", () => docs.chooseSpace(c))}
        {c.space && item("nospace", "book", "Move to No space", () => docs.moveCollection(c, toSpace(null)), "Take it out of its space; it shows under No space")}
        {item("archive", "archive", "Archive", () => docs.archiveCollection(c), "Hide the collection from the sidebar and All docs")}
      </div>
    </details>
  );
}
