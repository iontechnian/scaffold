import type { CollectionDTO, FolderDTO } from "../../api";
import { Icon } from "../../util";
import { DocTree } from "../docs/DocTree";
import { CollectionMenu } from "./CollectionMenu";
import type { SidebarDocs } from "./sidebar-docs";

interface Props {
  collection: CollectionDTO;
  /** Indent under a folder heading. */
  inFolder?: boolean;
  /** The open folders of its space, offered as move targets (SCAFF-7); none in "No space". */
  folders?: FolderDTO[];
  docs: SidebarDocs;
}

/** One collection in a space's tree (SCAFF-6): opens its page, and while open shows its doc tree below it. Its menu moves, renames and archives it (SCAFF-7). */
export function CollectionRow({ collection: c, inFolder, folders = [], docs }: Props) {
  const open = docs.openKey === c.key;
  const cls = `nav-item list collection has-menu ${inFolder ? "in-folder" : ""} ${open && !docs.showsItem ? "active" : ""} ${open ? "open" : ""}`;
  return (
    <>
      <div className={cls}>
        <button className="list-link" onClick={() => docs.open(c)} title={c.description ?? c.uri} aria-expanded={open}>
          <Icon name="book" size={13} />
          <span className="truncate">{c.name}</span>
        </button>
        <button className="icon-btn reveal" title="New diagram" aria-label={`New diagram in ${c.name}`} onClick={() => docs.newDoc(c, "diagram")}>
          <Icon name="diagram" size={13} />
        </button>
        <button className="icon-btn reveal" title="New page" aria-label={`New page in ${c.name}`} onClick={() => docs.newDoc(c, "markdown")}>
          <Icon name="plus" size={13} />
        </button>
        <CollectionMenu collection={c} folders={folders} docs={docs} />
      </div>
      {open && docs.tree && (
        <DocTree
          tree={docs.tree.docs}
          active={docs.activeDoc}
          className={inFolder ? "in-folder" : ""}
          onOpen={(n) => docs.openDoc(c, n)}
          onNewChild={(n, kind) => docs.newDoc(c, kind, { id: n.id, title: n.title })}
          onMove={docs.move}
          collection={c.key}
          actions={docs.docActions}
          showArchived={docs.showArchived}
          onShowArchived={docs.setShowArchived}
        />
      )}
    </>
  );
}
