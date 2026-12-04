export interface CollectionDTO {
  id: string;
  key: string;
  name: string;
  description: string | null;
  /** The collection's link prefix, e.g. `doc://arch/`: its docs' URIs start with it, and so does its activity's subject. */
  uri: string;
  /** The Tasker space it belongs to, as a readable link (`space://WEB`), or null. */
  space: string | null;
  /**
   * The Tasker folder of that space it sits in, as a readable link (`folder://WEB/Releases`), or
   * null when it sits at the space's root. Also null while its folder is archived, deleted or no
   * longer in the collection's space: the collection is then shown at the space's root, and comes
   * back into the folder if the folder is restored (decisions.md D59).
   */
  folder: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  /** Present (true) only for archived collections, which listings hide by default. */
  archived?: boolean;
}
