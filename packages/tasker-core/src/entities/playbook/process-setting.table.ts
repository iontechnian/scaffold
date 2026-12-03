/** Switchable process settings (e.g. `evidence_required_for_review`), instance-wide or per space. */
export interface ProcessSettingsTable {
  id: string;
  name: string;
  /** "*" for instance-wide, otherwise a space id (as for playbooks). */
  scope: string;
  /** The value as JSON text, e.g. "true". */
  value: string;
  updated_by: string;
  updated_at: string;
}
