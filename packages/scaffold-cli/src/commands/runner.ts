import type { RunnerDTO } from "@scaffold/runner-core";
import { seg } from "../api/api-client.js";
import { table } from "../table.js";
import type { CommandContext } from "./context.js";

export const RUNNER_USAGE = `  scaffold runner list                      Registered runners, online or offline, and their spaces
  scaffold runner show <RUNNER>             One runner (by name or id)
  scaffold runner assign <RUNNER> <SPACE>   Let a runner work in a space (admins only): it builds the space's
      ready tasks in To Do (moving a task to To Do releases it)
  scaffold runner unassign <RUNNER> <SPACE> Take a space off a runner (admins only)
  scaffold runner remove <RUNNER>           Remove a runner and its spaces, freeing its name (admins only;
      refused while it has open runs)`;

const spaces = (r: RunnerDTO) => (r.spaces.length ? r.spaces.map((s) => (s.archived ? `${s.key} (archived)` : s.key)).join(", ") : "(none)");
const budget = (usd: number | null) => (usd === null ? "none" : `$${usd.toFixed(2)}`);
const second = (iso: string) => iso.slice(0, 19).replace("T", " ");

const describe = (r: RunnerDTO) =>
  [
    `${r.name} (${r.id}): ${r.status}, version ${r.version}${r.sandbox ? `, sandbox ${r.sandbox}${r.sandbox_version !== null ? ` version ${r.sandbox_version}` : ""}` : ""}`,
    `  registered by ${r.actor} at ${r.registered_at.slice(0, 16).replace("T", " ")}, last heartbeat ${second(r.last_heartbeat_at)}`,
    `  spaces: ${spaces(r)}`,
    `  budgets: ${budget(r.run_budget_usd)} per run, ${budget(r.task_budget_usd)} per task`,
  ].join("\n");

/** `scaffold runner list | show | assign | unassign | remove` over `/api/runners` (RUN-3, RUN-15, PLAT-20). */
export async function runRunnerCommand(ctx: CommandContext): Promise<boolean> {
  const [cmd, runner, space, ...extra] = ctx.args;
  if (extra.length) return false;
  if (cmd === "list" && !runner) {
    const all = await (await ctx.client()).get<RunnerDTO[]>("/api/runners");
    ctx.print(all, () =>
      all.length ? table(all.map((r) => ({ name: r.name, status: r.status, version: r.version, last_heartbeat: second(r.last_heartbeat_at), spaces: spaces(r) }))) : "No runners have registered yet.",
    );
    return true;
  }
  if (!runner) return false;
  const client = await ctx.client();
  if (cmd === "show" && !space) {
    const r = await client.get<RunnerDTO>(`/api/runners/${seg(runner)}`);
    ctx.print(r, () => describe(r));
  } else if ((cmd === "assign" || cmd === "unassign") && space) {
    const path = `/api/runners/${seg(runner)}/spaces/${seg(space)}`;
    const r = cmd === "assign" ? await client.put<RunnerDTO>(path, {}) : await client.delete<RunnerDTO>(path);
    ctx.print(r, () => `${r.name} works in: ${spaces(r)}.`);
  } else if (cmd === "remove" && !space) {
    const r = await client.delete<RunnerDTO>(`/api/runners/${seg(runner)}`);
    ctx.print(r, () => `Removed runner ${r.name} (${r.id}, registered by ${r.actor}); its spaces were: ${spaces(r)}. The name is free again.`);
  } else return false;
  return true;
}
