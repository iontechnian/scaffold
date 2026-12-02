export interface AttachmentsTable {
  id: string;
  /** What the target is attached to, as its stable link: `task://tsk_...` (tasks are the only subjects for now). */
  subject: string;
  /** The doc or asset, as its stable link: `doc://<key>/doc_...` or `asset://ast_...`. Unique per subject. */
  target: string;
  note: string | null;
  /** Sparse sort order among the subject's attachments (steps of 1024; new ones go last). */
  position: number;
  created_by: string;
  created_at: string;
}
