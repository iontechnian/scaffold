import type { RunDTO } from "@scaffold/runner-core";
import { seg } from "../api/api-client.js";
import { ApiError } from "../api/api-error.js";
import { minute, table } from "../table.js";
import type { CommandContext } from "./context.js";

export const RUN_USAGE = `  scaffold run list <TASK>                  A task's runs (by task ref), oldest attempt first
  scaffold run end <RUN> --reason "..." [--status parked|failed|closed|merged] [--stage failed|skipped]
      End another runner's open run when the runner can't (admins only; its token lost or revoked;
      refused while it is online). --status defaults to parked; --stage ends a stage still running with it.`;

/** `scaffold run list | end` over `/api/runs` (RUN-4, RUN-16, PLAT-20). */
export async function runRunCommand(ctx: CommandContext): Promise<boolean> {
  const [cmd, id, ...extra] = ctx.args;
  if (!id || extra.length) return false;
  const v = ctx.values;
  if (cmd === "list") {
    const runs = await (await ctx.client()).get<RunDTO[]>(`/api/runs?${new URLSearchParams({ task: id })}`);
    ctx.print(runs, () =>
      table(runs.map((r) => ({ id: r.id, attempt: r.attempt, runner: r.runner.name, status: r.status, pr: r.pr, opened: minute(r.opened_at), ended: minute(r.ended_at), cost: `$${r.usage.cost_usd.toFixed(2)}` }))),
    );
  } else if (cmd === "end") {
    if (!v.reason) throw new ApiError("VALIDATION", "run end needs --reason.", 'Use run end <RUN> --reason "..." [--status parked|failed|closed|merged] [--stage failed|skipped].');
    const r = await (await ctx.client()).post<RunDTO>(`/api/runs/${seg(id)}/end`, { reason: v.reason, status: v.status, stage_status: v.stage });
    ctx.print(r, () => `Ended run ${r.attempt} of ${r.task.ref ?? r.task.id} (${r.id}) as ${r.status}, for runner ${r.runner.name}.`);
  } else return false;
  return true;
}
