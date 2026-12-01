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
