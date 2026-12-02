import type { Db } from "../../shared/db.js";
import type { ActorKind } from "@scaffold/platform-core";
import { refOf, type TaskRow } from "../task/task-row.js";
import type { CommentKind } from "./comment-kind.js";
import type { CommentDTO } from "./comment.dto.js";

export class CommentRepository {
  /** The most recent `limit` comments of a task, oldest first; `null` for all of them. */
  async listForTask(db: Db, row: TaskRow, limit: number | null): Promise<CommentDTO[]> {
    return (
      await db
        .selectFrom("comments as c")
        .leftJoin("actors as a", "a.id", "c.author_id")
        .select(["c.id", "c.author_id", "a.kind as author_kind", "c.via", "c.kind", "c.body", "c.created_at"])
        .where("c.task_id", "=", row.id)
        .orderBy("c.id", "desc")
        .$if(limit !== null, (q) => q.limit(limit!))
        .execute()
    )
      .reverse()
      .map(
        (c): CommentDTO => ({
          id: c.id,
          task_ref: refOf(row),
          author: c.author_id,
          author_kind: (c.author_kind as ActorKind | null) ?? null,
          via: c.via,
          kind: c.kind as CommentKind,
          body: c.body,
          created_at: c.created_at,
        }),
      );
  }
}
