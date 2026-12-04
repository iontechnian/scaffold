import type { CollectionDTO, DocNode, DocTreeDTO } from "../../api";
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
  open: (c: CollectionDTO) => void;
  openDoc: (c: CollectionDTO, node: DocNode) => void;
  newDoc: (c: CollectionDTO, kind: NewDocKind, parent?: { id: string; title: string }) => void;
  /** A new collection in a space (and folder), or with neither. */
  newCollection: (space?: string, folder?: { id: string; name: string }) => void;
  move: (moves: DocMove[]) => void;
}
