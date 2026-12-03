import { type Clock, invalid, notFound, type IdGenerator, type ActivityLogger, type ActorScope, requireAdmin } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { INSTANCE_SCOPE } from "../../shared/instance-scope.js";
import type { SpaceRepository } from "../space/space.repository.js";
import { BUILTIN_PLAYBOOKS, PLAYBOOK_NAMES, type PlaybookName } from "./builtin-playbooks.js";
import { playbookName } from "./playbook-name.js";
import type { PlaybookDTO } from "./playbook.dto.js";
import type { PlaybookRepository } from "./playbook.repository.js";

/**
 * Playbooks: user-editable process text for MCP prompts. Reads are open to everyone; writes reach
 * other users' agents, so they are admin-only (decisions.md D48).
 */
export class PlaybookService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly spaces: SpaceRepository,
    private readonly playbooks: PlaybookRepository,
    private readonly activity: ActivityLogger,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  /** Resolve a playbook for a space (space override, then instance override, then built-in). */
  async getPlaybook(name: string, space?: string | null): Promise<PlaybookDTO> {
    const pb = playbookName(name);
    const sp = space ? await this.spaces.resolve(this.db, space) : null;
    const rows = await this.db
      .selectFrom("playbooks")
      .selectAll()
      .where("name", "=", pb)
      .where("scope", "in", sp ? [sp.id, INSTANCE_SCOPE] : [INSTANCE_SCOPE])
      .execute();
    const row = (sp && rows.find((r) => r.scope === sp.id)) || rows.find((r) => r.scope === INSTANCE_SCOPE);
    const base = { name: pb, title: BUILTIN_PLAYBOOKS[pb].title };
    if (!row) return { ...base, space: null, source: "builtin", body: BUILTIN_PLAYBOOKS[pb].body, updated_by: null, updated_at: null };
    const isSpace = row.scope !== INSTANCE_SCOPE;
    return { ...base, space: isSpace ? sp!.key : null, source: isSpace ? "space" : "instance", body: row.body, updated_by: row.updated_by, updated_at: row.updated_at };
  }

  /** Every override that exists, plus the built-in names, for admin listings. */
  async listPlaybooks(): Promise<{ builtin: { name: string; title: string; description: string }[]; overrides: (PlaybookDTO & { scope: string })[] }> {
    const rows = await this.db
      .selectFrom("playbooks as p")
      .leftJoin("spaces as s", "s.id", "p.scope")
      .select(["p.name", "p.scope", "p.body", "p.updated_by", "p.updated_at", "s.key"])
      .orderBy("p.name")
      .orderBy("p.scope")
      .execute();
    return {
      builtin: PLAYBOOK_NAMES.map((n) => ({ name: n, title: BUILTIN_PLAYBOOKS[n].title, description: BUILTIN_PLAYBOOKS[n].description })),
      overrides: rows.map((r) => {
        const pb = r.name as PlaybookName;
        const isSpace = r.scope !== INSTANCE_SCOPE;
        return {
          name: pb,
          title: BUILTIN_PLAYBOOKS[pb]?.title ?? pb,
          scope: isSpace ? (r.key ?? r.scope) : "instance",
          space: isSpace ? (r.key ?? null) : null,
          source: isSpace ? "space" : "instance",
          body: r.body,
          updated_by: r.updated_by,
          updated_at: r.updated_at,
        };
      }),
    };
  }

  /** Override a playbook instance-wide or for one space. The previous text is kept in the activity log. */
  async setPlaybook(input: { name: string; space?: string | null; body: string }): Promise<PlaybookDTO> {
    requireAdmin(this.scope, "Changing a playbook", "scaffold-admin playbook set");
    const pb = playbookName(input.name);
    const body = input.body.trim();
    if (!body) throw invalid("Playbook body is empty.", "To go back to the default, reset the playbook instead.");
    if (body.length > 20_000) throw invalid("Playbook body is too long (max 20000 characters).", "Keep process text short; agents read it on every prompt.");
    const sp = input.space ? await this.spaces.resolve(this.db, input.space) : null;
    const scope = sp?.id ?? INSTANCE_SCOPE;
    await this.db.transaction().execute(async (trx) => {
      const before = await this.playbooks.effectiveBody(trx, pb, sp?.id);
      const existing = await trx.selectFrom("playbooks").select("id").where("name", "=", pb).where("scope", "=", scope).executeTakeFirst();
      if (existing) {
        await trx.updateTable("playbooks").set({ body, updated_by: this.scope.actor.id, updated_at: this.clock.now() }).where("id", "=", existing.id).execute();
      } else {
        await trx.insertInto("playbooks").values({ id: this.ids.newId("pbk"), name: pb, scope, body, updated_by: this.scope.actor.id, updated_at: this.clock.now() }).execute();
      }
      await this.activity.log(trx, {
        space_id: sp?.id,
        action: "playbook_updated",
        summary: `${this.scope.who} updated the ${pb} playbook for ${sp ? sp.key : "the whole instance"}`,
        changes: { body: [before, body] },
      });
    });
    return this.getPlaybook(pb, sp?.key);
  }

  /** Remove an override so the next level (instance, then built-in) applies again. */
  async resetPlaybook(input: { name: string; space?: string | null }): Promise<PlaybookDTO> {
    requireAdmin(this.scope, "Resetting a playbook", "scaffold-admin playbook reset");
    const pb = playbookName(input.name);
    const sp = input.space ? await this.spaces.resolve(this.db, input.space) : null;
    const scope = sp?.id ?? INSTANCE_SCOPE;
    await this.db.transaction().execute(async (trx) => {
      const before = await this.playbooks.effectiveBody(trx, pb, sp?.id);
      const res = await trx.deleteFrom("playbooks").where("name", "=", pb).where("scope", "=", scope).executeTakeFirst();
      if (Number(res.numDeletedRows) === 0) {
        throw notFound(`A ${pb} playbook override for ${sp ? sp.key : "the instance"}`, "Nothing to reset; list playbooks to see existing overrides.");
      }
      const after = await this.playbooks.effectiveBody(trx, pb, sp?.id);
      await this.activity.log(trx, {
        space_id: sp?.id,
        action: "playbook_reset",
        summary: `${this.scope.who} reset the ${pb} playbook for ${sp ? sp.key : "the whole instance"} to the ${sp ? "instance/built-in" : "built-in"} default`,
        changes: { body: [before, after] },
      });
    });
    return this.getPlaybook(pb, sp?.key);
  }
}
