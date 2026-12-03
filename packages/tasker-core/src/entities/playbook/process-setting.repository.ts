import type { Db } from "../../shared/db.js";
import { INSTANCE_SCOPE } from "../../shared/instance-scope.js";
import { PROCESS_SETTINGS, type ProcessSettingName } from "./process-settings.js";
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
    const rows = await db
      .selectFrom("process_settings")
      .selectAll()
      .where("name", "=", name)
      .where("scope", "in", spaceId ? [spaceId, INSTANCE_SCOPE] : [INSTANCE_SCOPE])
      .execute();
    const row = (spaceId && rows.find((r) => r.scope === spaceId)) || rows.find((r) => r.scope === INSTANCE_SCOPE);
    if (!row) return { value: PROCESS_SETTINGS[name].default, source: "default", row: null };
    return { value: JSON.parse(row.value) === true, source: row.scope === INSTANCE_SCOPE ? "instance" : "space", row };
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
