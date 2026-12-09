import { sql } from "kysely";
import type { PullRequestState } from "../../api/github-api.types.js";
import type { Db } from "../../shared/db.js";
import { linkValue, type LinkValue } from "./link-value.js";

/** A link whose current value differs from `acted_state`: what the runner acts on. */
export interface PendingLink {
  task_id: string;
  pull_request_id: string;
  number: number;
  value: LinkValue;
  /** `acted_state` as read: `markHandled` only writes over this, so an overlapping run's newer mark stands. */
  acted: string | null;
}

/**
 * The automation's reads and writes of `github_task_pull_requests.acted_state` (github.md §7).
 * Stateless; every method takes the executor.
 */
export class AutomationRepository {
  /**
   * Every link whose current value (`linkValue`) differs from its `acted_state`, removed ones
   * included, in task order. The comparison runs in SQL, with the same rule as `linkValue`, so only
   * pending links are read.
   */
  async pending(db: Db): Promise<PendingLink[]> {
    const rows = await db
      .selectFrom("github_task_pull_requests as l")
      .innerJoin("github_pull_requests as p", "p.id", "l.pull_request_id")
      .select(["l.task_id", "l.pull_request_id", "l.removed", "l.acted_state", "p.number", "p.state", "p.draft"])
      .where((eb) => {
        const current = eb
          .case()
          .when("l.removed", "is not", null)
          .then(sql.lit("removed"))
          .when("p.state", "=", sql.lit("merged"))
          .then(sql.lit("merged"))
          .when("p.state", "=", sql.lit("closed"))
          .then(sql.lit("closed"))
          .when("p.draft", "=", sql.lit(1))
          .then(sql.lit("draft"))
          .else(sql.lit("ready"))
          .end();
        return eb.or([eb("l.acted_state", "is", null), eb("l.acted_state", "<>", current)]);
      })
      .orderBy("l.task_id")
      .orderBy("p.number")
      .execute();
    return rows.map((r) => ({ task_id: r.task_id, pull_request_id: r.pull_request_id, number: r.number, value: linkValue(r, { state: r.state as PullRequestState, draft: r.draft }), acted: r.acted_state }));
  }

  /**
   * Records that the automation handled a link at the value it read, only while `acted_state` is still
   * what it read: when two runs overlap, the later write can't put back an older value, which would
   * make the link pending again. Returns whether it wrote.
   */
  async markHandled(db: Db, link: PendingLink): Promise<boolean> {
    const res = await db
      .updateTable("github_task_pull_requests")
      .set({ acted_state: link.value })
      .where("task_id", "=", link.task_id)
      .where("pull_request_id", "=", link.pull_request_id)
      .where((eb) => (link.acted === null ? eb("acted_state", "is", null) : eb("acted_state", "=", link.acted)))
      .executeTakeFirst();
    return Number(res.numUpdatedRows) > 0;
  }

  /** Undoes this run's `markHandled` (only while the link still holds the value it wrote), so the link is pending again. */
  async restore(db: Db, link: PendingLink): Promise<void> {
    await db
      .updateTable("github_task_pull_requests")
      .set({ acted_state: link.acted })
      .where("task_id", "=", link.task_id)
      .where("pull_request_id", "=", link.pull_request_id)
      .where("acted_state", "=", link.value)
      .execute();
  }
}
