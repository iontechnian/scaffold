import type { Db } from "../../shared/db.js";
import { INSTANCE_SCOPE } from "../../shared/instance-scope.js";
import type { ProcessSettingRegistry } from "./process-setting-registry.js";
import type { TaskerProcessSettingName } from "./process-settings.js";
import type { ProcessSettingsTable } from "./process-setting.table.js";

export interface EffectiveSetting {
  value: boolean;
  source: "space" | "instance" | "default";
  row: ProcessSettingsTable | null;
}

/**
 * Process settings lookups over the registry's settings (Tasker's and other modules'). Stateless
 * apart from the registry; every method takes the executor. A stored value of a setting no loaded
 * module defines is ignored.
 */
export class ProcessSettingRepository {
  constructor(private readonly registry: ProcessSettingRegistry) {}

  /** The value that applies to a space (or the instance): space override, then instance override, then the default. */
  async effective(db: Db, name: TaskerProcessSettingName | (string & {}), spaceId?: string | null): Promise<EffectiveSetting> {
    this.registry.get(name);
    return (await this.effectiveAll(db, spaceId, [name]))[name]!;
  }

  /**
   * Every registered setting (or the ones named) as it applies to a space or the instance, in one
   * query (none when no names are given: the result is then empty).
   */
  async effectiveAll(db: Db, spaceId?: string | null, names: readonly string[] = this.registry.names): Promise<Record<string, EffectiveSetting>> {
    if (names.length === 0) return {};
    const rows = await db
      .selectFrom("process_settings")
      .selectAll()
      .where("name", "in", [...names])
      .where("scope", "in", spaceId ? [spaceId, INSTANCE_SCOPE] : [INSTANCE_SCOPE])
      .execute();
    const out: Record<string, EffectiveSetting> = {};
    for (const name of names) {
      const mine = rows.filter((r) => r.name === name);
      const row = (spaceId && mine.find((r) => r.scope === spaceId)) || mine.find((r) => r.scope === INSTANCE_SCOPE);
      out[name] = row
        ? { value: JSON.parse(row.value) === true, source: row.scope === INSTANCE_SCOPE ? "instance" : "space", row }
        : { value: this.registry.get(name).default, source: "default", row: null };
    }
    return out;
  }

  /** Registered settings someone set, grouped by scope ("*" or space id), for get_overview's `process`. */
  async customByScope(db: Db): Promise<Map<string, Partial<Record<string, boolean>>>> {
    const out = new Map<string, Partial<Record<string, boolean>>>();
    for (const r of await db.selectFrom("process_settings").select(["name", "scope", "value"]).execute()) {
      if (!this.registry.has(r.name)) continue;
      out.set(r.scope, { ...out.get(r.scope), [r.name]: JSON.parse(r.value) === true });
    }
    return out;
  }
}
