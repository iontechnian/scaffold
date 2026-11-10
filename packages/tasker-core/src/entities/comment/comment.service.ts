import type { Clock } from "../../shared/clock.js";
import type { Db } from "../../shared/db.js";
import type { IdGenerator } from "../../shared/ids.js";
import type { ActivityLogger } from "../activity/activity-logger.js";
import type { ActorScope } from "../actor/actor-scope.js";
import { refOf, type TaskRow } from "../task/task-row.js";
import type { TaskRepository } from "../task/task.repository.js";
import type { CommentKind } from "./comment-kind.js";
import type { CommentDTO } from "./comment.dto.js";
import type { AddCommentInput } from "./comment.shapes.js";

export class CommentService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly tasks: TaskRepository,
    private readonly activity: ActivityLogger,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  async addComment(input: AddCommentInput): Promise<CommentDTO> {
    return this.db.transaction().execute(async (trx) => {
      const row = await this.tasks.resolveRow(trx, input.task);
      return this.insert(trx, row, input.body, input.kind ?? "comment");
    });
  }

  /** Post a comment (also used by update_task's `comment`): bumps the task's updated_at and logs it. */
  async insert(db: Db, row: TaskRow, body: string, kind: CommentKind): Promise<CommentDTO> {
    const ts = this.clock.now();
    const id = this.ids.newId("cmt");
    const { actor, via } = this.scope;
    await db.insertInto("comments").values({ id, task_id: row.id, author_id: actor.id, kind, body, via, created_at: ts, updated_at: ts }).execute();
    await db.updateTable("tasks").set({ updated_at: ts }).where("id", "=", row.id).execute();
    const preview = body.replace(/\s+/g, " ").trim();
    await this.activity.log(db, {
      task_id: row.id,
      space_id: row.space_id,
      action: "commented",
      summary: `${this.scope.who} ${kind === "comment" ? "commented" : `posted a ${kind} note`} on ${refOf(row)}: ${preview.length > 100 ? `${preview.slice(0, 97)}...` : preview}`,
    });
    return { id, task_ref: refOf(row), author: actor.id, author_kind: actor.kind, via, kind, body, created_at: ts };
  }
}
