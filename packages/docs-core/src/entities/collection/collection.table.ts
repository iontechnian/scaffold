export interface CollectionsTable {
  id: string;
  /** Lowercase, 2 to 20 characters, unique; used in URIs (`doc://arch/...`). Never changes. */
  key: string;
  name: string;
  description: string | null;
  /** Optional Tasker space the collection belongs to, as its stable link (`space://spc_...`), or null (decisions.md D33). */
  space: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
}
