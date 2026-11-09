export const COMMENT_KINDS = ["comment", "progress", "question", "decision", "result"] as const;
export type CommentKind = (typeof COMMENT_KINDS)[number];
