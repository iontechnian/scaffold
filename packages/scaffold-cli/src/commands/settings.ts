import type { ProcessSettingsDTO } from "@scaffold/tasker-core";
import { ApiError } from "../api/api-error.js";
import { minute, table } from "../table.js";
import type { CommandContext } from "./context.js";

export const SETTINGS_USAGE = `  scaffold settings show [--space KEY]      Process settings and where each value comes from
  scaffold settings set <name> on|off|inherit [--space KEY]
      Set a process setting instance-wide or for one space (admins only; inherit removes that level's
      value), e.g. scaffold settings set evidence_required_for_review on --space WEB`;

const VALUES = new Map<string, boolean | null>([
  ["on", true],
  ["off", false],
  ["inherit", null],
]);

const rows = (p: ProcessSettingsDTO) => p.settings.map((x) => ({ name: x.name, value: x.value ? "on" : "off", source: x.source, updated_by: x.updated_by, updated: minute(x.updated_at) }));

/** `scaffold settings show | set`: process settings over `/api/process` (PLAT-20). */
export async function runSettingsCommand(ctx: CommandContext): Promise<boolean> {
  const [cmd, ...rest] = ctx.args;
  const space = ctx.values.space;
  if (cmd === "show" && rest.length === 0) {
    const p = await (await ctx.client()).get<ProcessSettingsDTO>(`/api/process${space ? `?${new URLSearchParams({ space })}` : ""}`);
    ctx.print(p, () => table(rows(p)));
    return true;
  }
  if (cmd === "set" && rest.length === 2) {
    const [name, raw] = rest as [string, string];
    const value = VALUES.get(raw.toLowerCase());
    if (value === undefined) throw new ApiError("VALIDATION", `Unknown value "${raw}".`, "Use on, off or inherit.");
    const p = await (await ctx.client()).put<ProcessSettingsDTO>("/api/process", { name, value, space });
    const x = p.settings.find((s) => s.name === name);
    ctx.print(p, () => (x ? `${x.name} is now ${x.value ? "on" : "off"} for ${p.space ?? "the whole instance"} (from the ${x.source}).` : table(rows(p))));
    return true;
  }
  return false;
}
