import type { CollectionChanges, CollectionDTO, DocNode, DocTreeDTO } from "../../api";
import type { DocActions } from "../docs/doc-actions";
import type { NewDocKind } from "../docs/DocsDialogs";
import type { DocMove } from "../docs/tree-drop";

/** What the sidebar's collection rows show and do (SCAFF-6): the open collection's tree, opening and creating docs, new collections. Built by `useSidebarDocs`. */
export interface SidebarDocs {
  /** The open collection's key (lower case), while Docs shows one. */
  openKey: string | undefined;
  /** The open doc (its slug or id). */
  activeDoc: string | undefined;
  /** A doc or file is shown, not the collection's own page. */
  showsItem: boolean;
  /** The open collection's page tree (null while loading). */
  tree: DocTreeDTO | null;
  /** Whether the tree includes archived docs (greyed, badged), and its toggle (DOCS-14). */
  showArchived: boolean;
  setShowArchived: (show: boolean) => void;
  /** Archive, restore and delete a doc (DOCS-14), from a tree row's menu or the doc's header. */
  docActions: DocActions;
  open: (c: CollectionDTO) => void;
  openDoc: (c: CollectionDTO, node: DocNode) => void;
  newDoc: (c: CollectionDTO, kind: NewDocKind, parent?: { id: string; title: string }) => void;
  /** A new collection in a space (and folder), or with neither. */
  newCollection: (space?: string, folder?: { id: string; name: string }) => void;
  move: (moves: DocMove[]) => void;
  /** Move a collection to another folder or space (SCAFF-7); a refusal shows the server's hint. */
  moveCollection: (c: CollectionDTO, changes: CollectionChanges) => void;
  /** Open the dialog that moves a collection to another space (and a folder there). */
  chooseSpace: (c: CollectionDTO) => void;
  /** Open the rename dialog. */
  renameCollection: (c: CollectionDTO) => void;
  /** Archive a collection, after a confirmation. */
  archiveCollection: (c: CollectionDTO) => void;
}
