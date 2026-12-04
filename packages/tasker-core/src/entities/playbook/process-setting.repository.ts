import type { Db } from "../../shared/db.js";
import { INSTANCE_SCOPE } from "../../shared/instance-scope.js";
import { PROCESS_SETTING_NAMES, PROCESS_SETTINGS, type ProcessSettingName } from "./process-settings.js";
import type { ProcessSettingsTable } from "./process-setting.table.js";

export interface EffectiveSetting {
  value: boolean;
  source: "space" | "instance" | "default";
  row: ProcessSettingsTable | null;
}

/** Process settings lookups. Stateless; every method takes the executor. */
export class ProcessSettingRepository {
  /** The value that applies to a space (or the instance): space override, then instance override, then the default. */
  async effective(db: Db, name: ProcessSettingName, spaceId?: string | null): Promise<EffectiveSetting> {
    return (await this.effectiveAll(db, spaceId, [name]))[name];
  }

  /**
   * Every setting (or the ones named) as it applies to a space or the instance, in one query (none
   * when no names are given: the result is then empty).
   */
  async effectiveAll(db: Db, spaceId?: string | null, names: readonly ProcessSettingName[] = PROCESS_SETTING_NAMES): Promise<Record<ProcessSettingName, EffectiveSetting>> {
    if (names.length === 0) return {} as Record<ProcessSettingName, EffectiveSetting>;
    const rows = await db
      .selectFrom("process_settings")
      .selectAll()
      .where("name", "in", [...names])
      .where("scope", "in", spaceId ? [spaceId, INSTANCE_SCOPE] : [INSTANCE_SCOPE])
      .execute();
    const out = {} as Record<ProcessSettingName, EffectiveSetting>;
    for (const name of names) {
      const mine = rows.filter((r) => r.name === name);
      const row = (spaceId && mine.find((r) => r.scope === spaceId)) || mine.find((r) => r.scope === INSTANCE_SCOPE);
      out[name] = row
        ? { value: JSON.parse(row.value) === true, source: row.scope === INSTANCE_SCOPE ? "instance" : "space", row }
        : { value: PROCESS_SETTINGS[name].default, source: "default", row: null };
    }
    return out;
  }

  /** Settings someone set, grouped by scope ("*" or space id), for get_overview's `process`. */
  async customByScope(db: Db): Promise<Map<string, Partial<Record<ProcessSettingName, boolean>>>> {
    const out = new Map<string, Partial<Record<ProcessSettingName, boolean>>>();
    for (const r of await db.selectFrom("process_settings").select(["name", "scope", "value"]).execute()) {
      out.set(r.scope, { ...out.get(r.scope), [r.name as ProcessSettingName]: JSON.parse(r.value) === true });
    }
    return out;
  }
}
