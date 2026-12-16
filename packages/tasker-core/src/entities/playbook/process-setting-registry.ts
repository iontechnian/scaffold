import { invalid, ScaffoldError } from "@scaffold/platform-core";
import type { ProcessSettingDefinition } from "./process-setting-definition.js";

/**
 * Every process setting the loaded modules define: Tasker's own, then the ones other modules pass
 * in (`TaskerNeeds.processSettings`), in that order. Built per container (a few entries), so a name
 * is checked against what is loaded at call time rather than by a static enum (github.md §7).
 */
export class ProcessSettingRegistry {
  private readonly byName = new Map<string, ProcessSettingDefinition>();

  constructor(definitions: readonly ProcessSettingDefinition[]) {
    for (const d of definitions) {
      if (this.byName.has(d.name)) throw new ScaffoldError("CONFLICT", `Process setting "${d.name}" is defined twice.`, "Give each module's process settings their own names.");
      this.byName.set(d.name, d);
    }
  }

  /** Every name, in definition order. */
  get names(): string[] {
    return [...this.byName.keys()];
  }

  has(name: string): boolean {
    return this.byName.has(name);
  }

  /** The definition of a setting; VALIDATION naming the valid settings when there is none. */
  get(name: string): ProcessSettingDefinition {
    const d = this.byName.get(name);
    if (!d) throw invalid(`Unknown process setting "${name}".`, `Valid settings: ${this.names.join(", ")}.`);
    return d;
  }
}
