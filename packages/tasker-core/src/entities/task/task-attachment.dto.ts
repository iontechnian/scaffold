/**
 * A doc or file attached to a task, as get_task shows it. Attachments belong to Docs
 * (docs/suite/docs.md §7), which Tasker can't import, so Tasker declares the fields it shows and
 * Docs' enrichers, passed in through `TaskerNeeds`, fill them (decisions.md D38). The server's
 * composition checks that Docs' `AttachmentView` fits this type.
 */
export interface TaskAttachment {
  id: string;
  /** The target's readable link: `doc://arch/system-overview` or `asset://ast_...`. */
  uri: string;
  /**
   * The doc's kind (`markdown`, `file`, `diagram`, or another loaded kind), or `asset` for a file
   * attached directly. For a target that no longer exists (`missing`), what its stored link names:
   * `doc`, `asset`, or `unknown` for a link of neither form.
   */
  kind: string;
  /** Null when the target can't be found any more. */
  title: string | null;
  /** For a file (an asset or a file doc); null for other docs. */
  media_type: string | null;
  /** Where the server serves the file's bytes; null for other docs. */
  content_url: string | null;
  note: string | null;
  position: number;
  created_by: string;
  created_at: string;
  /** Present (true) only when the target can't be found any more. */
  missing?: true;
}

/** On task summaries when Docs is loaded and the task has attachments. */
export interface AttachmentsSummaryPart {
  attachment_count?: number;
}

/** On get_task when Docs is loaded (empty when the task has none). */
export interface AttachmentsDetailPart {
  attachments?: TaskAttachment[];
}
