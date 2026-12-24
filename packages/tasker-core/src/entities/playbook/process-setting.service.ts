import { type ActivityLogger, type ActorScope, type Clock, type IdGenerator, invalid, requireAdmin } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { INSTANCE_SCOPE } from "../../shared/instance-scope.js";
import type { SpaceRepository } from "../space/space.repository.js";
import type { ProcessSettingsDTO } from "./process-setting.dto.js";
import type { ProcessSettingRepository } from "./process-setting.repository.js";
import type { GetProcessSettingsInput, SetProcessSettingInput } from "./process-setting.shapes.js";
import type { ProcessSettingRegistry } from "./process-setting-registry.js";

const label = (name: string) => name.replace(/_/g, " ");

/**
 * Process settings (decisions.md D46): switches on a team's process, instance-wide or per space,
 * resolved like playbooks. Anyone reads them; only human admins change them, instance-wide and per
 * space (decisions.md D48), because a setting such as `evidence_required_for_review` exists to hold
 * agents to a rule. The settings are the registry's: Tasker's and other modules' (`TaskerNeeds.processSettings`),
 * so a name is checked here, at call time, against what is loaded.
 */
export class ProcessSettingService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly spaces: SpaceRepository,
    private readonly settings: ProcessSettingRepository,
    private readonly registry: ProcessSettingRegistry,
    private readonly activity: ActivityLogger,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  /** Every setting as it applies to a space (or the instance), with where each value comes from. */
  async getProcessSettings(input: GetProcessSettingsInput = {}): Promise<ProcessSettingsDTO> {
    const sp = input.space ? await this.spaces.resolve(this.db, input.space) : null;
    const all = await this.settings.effectiveAll(this.db, sp?.id);
    const settings = this.registry.names.map((name) => {
      const e = all[name]!;
      return { name, value: e.value, source: e.source, description: this.registry.get(name).description, updated_by: e.row?.updated_by ?? null, updated_at: e.row?.updated_at ?? null };
    });
    return { space: sp?.key ?? null, settings };
  }

  /** Sets one setting for a space or the instance; null removes that level's value. Human admins only. */
  async setProcessSetting(input: SetProcessSettingInput): Promise<ProcessSettingsDTO> {
    requireAdmin(this.scope, "Changing a process setting", "scaffold settings set <name> on|off|inherit [--space KEY]");
    const name = this.registry.get(input.name.trim()).name;
    if (this.scope.actor.kind !== "human") {
      throw invalid(`Only humans can change process settings; ${this.scope.actor.id} is an agent.`, "Ask a human to change it in Space settings (web) or with scaffold settings set.");
    }
    const sp = input.space ? await this.spaces.resolve(this.db, input.space) : null;
    const scope = sp?.id ?? INSTANCE_SCOPE;
    const where = sp ? sp.key : "the whole instance";
    await this.db.transaction().execute(async (trx) => {
      const before = await this.settings.effective(trx, name, sp?.id);
      const existing = await trx.selectFrom("process_settings").select(["id", "value"]).where("name", "=", name).where("scope", "=", scope).executeTakeFirst();
      if (input.value === null) {
        if (!existing) return;
        await trx.deleteFrom("process_settings").where("id", "=", existing.id).execute();
      } else if (existing) {
        if (JSON.parse(existing.value) === input.value) return;
        await trx.updateTable("process_settings").set({ value: JSON.stringify(input.value), updated_by: this.scope.actor.id, updated_at: this.clock.now() }).where("id", "=", existing.id).execute();
      } else {
        await trx
          .insertInto("process_settings")
          .values({ id: this.ids.newId("prs"), name, scope, value: JSON.stringify(input.value), updated_by: this.scope.actor.id, updated_at: this.clock.now() })
          .execute();
      }
      const after = await this.settings.effective(trx, name, sp?.id);
      const summary =
        input.value === null
          ? `${this.scope.who} removed ${where}'s "${label(name)}" setting (now ${after.value ? "on" : "off"}, from the ${after.source === "instance" ? "instance" : "default"})`
          : `${this.scope.who} turned "${label(name)}" ${input.value ? "on" : "off"} for ${where}`;
      await this.activity.log(trx, { space_id: sp?.id, action: "process_setting_updated", summary, changes: { [name]: [before.value, after.value] } });
    });
    return this.getProcessSettings({ space: sp?.key });
  }
}
