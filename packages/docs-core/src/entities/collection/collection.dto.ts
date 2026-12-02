export interface CollectionDTO {
  id: string;
  key: string;
  name: string;
  description: string | null;
  /** The collection's link prefix, e.g. `doc://arch/`: its docs' URIs start with it, and so does its activity's subject. */
  uri: string;
  /** The Tasker space it belongs to, as a readable link (`space://WEB`), or null. */
  space: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  /** Present (true) only for archived collections, which listings hide by default. */
  archived?: boolean;
}
