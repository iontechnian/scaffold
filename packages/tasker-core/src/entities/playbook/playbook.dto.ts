export interface PlaybookDTO {
  name: string;
  title: string;
  /** What the playbook is for (which prompt uses it). */
  description: string;
  /** Space key the resolved text belongs to, or null for instance-wide/built-in. */
  space: string | null;
  /** Where the text came from: a space override, the instance override, or the built-in default. */
  source: "space" | "instance" | "builtin";
  body: string;
  updated_by: string | null;
  updated_at: string | null;
}

/** Every playbook as it applies to a space (or the instance), as GET /api/playbooks returns them. */
export interface PlaybooksDTO {
  /** The space key, or null for the instance. */
  space: string | null;
  playbooks: PlaybookDTO[];
}

/** One change to a playbook at one level (a space, or the instance), from the activity log. */
export interface PlaybookVersionDTO {
  /** The activity entry's id. */
  id: string;
  action: "playbook_updated" | "playbook_reset";
  actor: string;
  via: string | null;
  summary: string;
  created_at: string;
  /** The text that applied at that level before the change; null when the entry didn't record it. */
  before: string | null;
  /** The text that applied after it: the saved text, or after a reset the level below's; null when the entry didn't record it. */
  after: string | null;
}

/** A playbook's history at one level, newest first, as playbookHistory returns it. */
export interface PlaybookHistoryDTO {
  name: string;
  /** The space key, or null for the instance-wide level. */
  space: string | null;
  versions: PlaybookVersionDTO[];
}
