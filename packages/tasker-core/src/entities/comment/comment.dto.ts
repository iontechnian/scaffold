import type { ActorKind } from "@scaffold/platform-core";
import type { CommentKind } from "./comment-kind.js";

export interface CommentDTO {
  id: string;
  task_ref: string;
  author: string;
  author_kind: ActorKind | null;
  /** The connection that posted this on the author's behalf, when different from the author. */
  via: string | null;
  kind: CommentKind;
  body: string;
  created_at: string;
}

/** What add_comment returns to agents by default (detail: "compact", decisions.md D94): the comment without its body, which the caller just sent. */
export type CommentCompact = Pick<CommentDTO, "id" | "task_ref" | "kind" | "created_at">;
