export interface SavedViewsTable {
  id: string;
  name: string;
  /** "*" for instance-wide, otherwise a space id. */
  scope: string;
  /** JSON object: a subset of the query_tasks filters, stored as given. */
  filters: string;
  position: number;
  created_by: string;
  created_at: string;
  updated_at: string;
}
