import type { DeleteDocResultDTO } from "../../api";
import type { DocPlace } from "./doc-subtree";

/** The doc an action is about: a tree row's node or the open doc. */
export interface DocTarget {
  id: string;
  title: string;
  kind: string;
  /** Its collection's key. */
  collection: string;
}

/**
 * What the doc view's header and the tree rows' menus can do to a doc (DOCS-14), built by
 * `useSidebarDocs`: archive (after a dialog), restore, and for admins delete an archived doc for good
 * (after a dialog).
 */
export interface DocActions {
  /** Whether Delete permanently is offered: only admins may delete (the server says FORBIDDEN otherwise). */
  admin: boolean;
  archive: (doc: DocTarget) => void;
  restore: (doc: DocTarget) => void;
  remove: (doc: DocTarget) => void;
}

/** A doc archived or deleted through `DocRemovalDialog`: where it was in its tree, and what the delete removed. */
export interface DocRemoved {
  mode: "archive" | "delete";
  collection: string;
  place: DocPlace;
  deleted?: DeleteDocResultDTO;
}
