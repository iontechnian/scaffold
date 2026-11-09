export interface PlaybooksTable {
  id: string;
  name: string;
  /** "*" for instance-wide, otherwise a space id. */
  scope: string;
  body: string;
  updated_by: string;
  updated_at: string;
}
