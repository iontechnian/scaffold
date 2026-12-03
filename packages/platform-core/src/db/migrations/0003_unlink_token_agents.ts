import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

/**
 * Agent tokens work for a human only when an admin confirmed it (`--for`) or the human created the
 * token (TASKER-46, decisions.md D48 (5)). Before that, `actors.owner_id` of an agent only named who
 * registered it as a persona, so an agent that already holds a token may carry an owner nobody
 * confirmed (a member who registered `eve-claude` before the admin issued Eve's token). Clear those;
 * such an agent then belongs to itself, and an admin links it with `token create <id> --agent --for <human>`.
 * Dialect-neutral: one UPDATE with an IN subquery.
 */
export const m0003_unlink_token_agents: Migration = {
  async up(db: Kysely<any>) {
    await db
      .updateTable("actors")
      .set({ owner_id: null })
      .where("kind", "=", "agent")
      .where("owner_id", "is not", null)
      .where("id", "in", db.selectFrom("api_tokens").select("actor_id"))
      .execute();
  },
};
