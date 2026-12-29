/** One doc in a collection's tree (`list_docs` with a collection): no content. */
export interface DocNode {
  id: string;
  slug: string;
  /** Readable link, e.g. `doc://arch/system-overview`. */
  uri: string;
  kind: string;
  title: string;
  position: number;
  version: number;
  child_count: number;
  children: DocNode[];
  /** Present (true) only for archived docs, which the tree hides by default. */
  archived?: boolean;
}

/** One doc as `get_doc` returns it. Kind-specific fields (markdown: `content`; file: `asset`) are added by its kind. */
export interface DocDTO {
  id: string;
  /** The collection's key. */
  collection: string;
  slug: string;
  /** Readable link, e.g. `doc://arch/system-overview`: what to type and show. */
  uri: string;
  /** Stable link, e.g. `doc://arch/doc_...`: what to store, since it survives a slug change. */
  stable_uri: string;
  kind: string;
  /** The web app's viewer for the kind. */
  viewer: string;
  title: string;
  /** The parent doc's readable link, or null at the top level. */
  parent: string | null;
  position: number;
  /** Pass as `expected_version` to `update_doc` to detect someone else's edit. */
  version: number;
  created_by: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
  archived?: boolean;
  [kindField: string]: unknown;
}

/** `list_docs` with a collection: the collection and its tree. */
export interface DocTreeDTO {
  collection: { key: string; name: string; description: string | null; uri: string };
  docs: DocNode[];
}

/** One doc `delete_doc` removed: its links as they were, for the caller to drop or report. */
export interface DeletedDocDTO {
  id: string;
  /** The readable link it had, e.g. `doc://arch/system-overview`; its slug is free again. */
  uri: string;
  /** The stable link it had (`doc://arch/doc_...`), which attachments and embeds store; they now show as missing. */
  stable_uri: string;
  kind: string;
  title: string;
}

/** What `delete_doc` returns: the doc asked for and every doc of its subtree that went with it. */
export interface DeleteDocResultDTO {
  deleted: DeletedDocDTO;
  /** The doc's descendants, deleted with it (children, their children, ...), in tree order. */
  descendants: DeletedDocDTO[];
}
