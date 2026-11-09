import type { Db } from "../../shared/db.js";
import { INSTANCE_SCOPE } from "../../shared/instance-scope.js";
import { BUILTIN_PLAYBOOKS, type PlaybookName } from "./builtin-playbooks.js";

export class PlaybookRepository {
  /** The text that applies to a space: space override, then instance override, then built-in. */
  async effectiveBody(db: Db, name: PlaybookName, spaceId?: string): Promise<string> {
    const rows = await db
      .selectFrom("playbooks")
      .select(["scope", "body"])
      .where("name", "=", name)
      .where("scope", "in", spaceId ? [spaceId, INSTANCE_SCOPE] : [INSTANCE_SCOPE])
      .execute();
    return ((spaceId && rows.find((r) => r.scope === spaceId)) || rows.find((r) => r.scope === INSTANCE_SCOPE))?.body ?? BUILTIN_PLAYBOOKS[name].body;
  }

  /**
   * The review conventions for a task's space, but only when someone customised them: built-in
   * defaults are generic and would cost tokens on every get_task without telling agents anything.
   */
  async customReviewProcess(db: Db, spaceId: string): Promise<{ process?: { review: string; source: "space" | "instance" } }> {
    const rows = await db.selectFrom("playbooks").select(["scope", "body"]).where("name", "=", "review").where("scope", "in", [spaceId, INSTANCE_SCOPE]).execute();
    const row = rows.find((r) => r.scope === spaceId) ?? rows.find((r) => r.scope === INSTANCE_SCOPE);
    return row ? { process: { review: row.body, source: row.scope === INSTANCE_SCOPE ? "instance" : "space" } } : {};
  }

  /** Customised playbooks grouped by scope ("*" or space id), for get_overview. */
  async customByScope(db: Db): Promise<Map<string, Partial<Record<PlaybookName, string>>>> {
    const out = new Map<string, Partial<Record<PlaybookName, string>>>();
    for (const r of await db.selectFrom("playbooks").select(["name", "scope", "body"]).execute()) {
      out.set(r.scope, { ...out.get(r.scope), [r.name as PlaybookName]: r.body });
    }
    return out;
  }
}
