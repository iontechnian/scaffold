import type { CommentDTO, CommentKind } from "@scaffold/tasker-core";
import { enc, req } from "./client";

export const commentApi = {
  addComment: (ref: string, body: string, kind: CommentKind) => req<CommentDTO>("POST", `/api/tasks/${enc(ref)}/comments`, { body, kind }),
};
