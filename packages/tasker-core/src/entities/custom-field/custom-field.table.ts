export interface CustomFieldsTable {
  id: string;
  space_id: string;
  name: string;
  /** text | number | select | date */
  type: string;
  /** JSON array of allowed values (select fields only). */
  options: string | null;
  description: string | null;
  position: number;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
}
