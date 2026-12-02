/**
 * One attachment as it is shown (docs/suite/docs.md §7): the target in its readable form, with what
 * a list needs to show it without another call. Tasker declares the same fields as `TaskAttachment`
 * (it can't import Docs), and the server's composition checks that this type fits it.
 */
export interface AttachmentView {
  id: string;
  /** The target's readable link: `doc://arch/system-overview` or `asset://ast_...`. */
  uri: string;
  /**
   * The doc's kind (`markdown`, `file`, `diagram`, or another loaded kind), or `asset` for an asset
   * attached directly. For a target that no longer exists (`missing`), what its stored link names:
   * `doc`, `asset`, or `unknown` for a link of neither form.
   */
  kind: string;
  /** The doc's title, or the asset's title (its filename when it has none). Null when the target no longer exists. */
  title: string | null;
  /** The file's media type, for an asset or a file doc; null for other docs. */
  media_type: string | null;
  /** Where the server serves the file's bytes, for an asset or a file doc; null for other docs. */
  content_url: string | null;
  note: string | null;
  position: number;
  created_by: string;
  created_at: string;
  /** Present (true) only when the target can't be found any more; `uri` is then the stored link. */
  missing?: true;
}

/** An attachment with its subject: what `attach` returns and a subject's listing holds. */
export interface AttachmentDTO extends AttachmentView {
  /** The subject's readable link, e.g. `task://TASKER-12`. */
  subject: string;
}
