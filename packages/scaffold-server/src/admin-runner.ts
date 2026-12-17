// `scaffold-admin runner ...`: runners and the spaces assigned to them (RUN-3, docs/suite/runner.md
// §4 and §7, decisions.md D74), and removing one (RUN-15, D79). Kept apart from admin.ts so the CLI's groups stay one dispatch line
// each there. Runners register themselves over HTTP; the CLI lists them, assigns spaces and removes them.
import { ScaffoldError } from "@scaffold/platform-core";
import type { RunnerDTO, Services } from "@scaffold/runner-core";

export const RUNNER_USAGE = `  scaffold-admin runner list                     Registered runners, online or offline, and their spaces
  scaffold-admin runner show <RUNNER>            One runner (by name or id)
  scaffold-admin runner assign <RUNNER> <SPACE>  Let a runner work in a space: it builds the space's
      ready tasks in To Do (moving a task to To Do releases it)
  scaffold-admin runner unassign <RUNNER> <SPACE>  Take a space off a runner
  scaffold-admin runner remove <RUNNER>          Remove a runner and its spaces, freeing its name
      (refused while it has open runs)`;

type Out = (line: string) => void;

const spaces = (r: RunnerDTO) => (r.spaces.length ? r.spaces.map((s) => (s.archived ? `${s.key} (archived)` : s.key)).join(", ") : "(none)");

const describe = (r: RunnerDTO, out: Out) => {
  out(`${r.name} (${r.id}): ${r.status}, version ${r.version}${r.sandbox ? `, sandbox ${r.sandbox}${r.sandbox_version !== null ? ` version ${r.sandbox_version}` : ""}` : ""}`);
  out(`  registered by ${r.actor} at ${r.registered_at.slice(0, 16)}, last heartbeat ${r.last_heartbeat_at.slice(0, 19)}`);
  out(`  spaces: ${spaces(r)}`);
  out(`  budgets: ${budget(r.run_budget_usd)} per run, ${budget(r.task_budget_usd)} per task`);
};

const budget = (usd: number | null) => (usd === null ? "none" : `$${usd.toFixed(2)}`);

/** Runs `runner <cmd> ...`; `args` are the words after `runner`. */
export async function runRunnerCommand(svc: { services: Pick<Services, "runners" | "runnerSpaces"> }, args: readonly (string | undefined)[], out: Out = console.log): Promise<void> {
  const [cmd, runner, space] = args;
  if (cmd === "list") {
    const all = await svc.services.runners.list();
    if (!all.length) return out("No runners have registered yet.");
    for (const r of all) out(`${r.name.padEnd(20)} ${r.status.padEnd(8)} ${r.version.padEnd(10)} last heartbeat ${r.last_heartbeat_at.slice(0, 19)}  spaces: ${spaces(r)}`);
  } else if (cmd === "show" && runner) {
    describe(await svc.services.runners.get(runner), out);
  } else if (cmd === "assign" && runner && space) {
    const r = await svc.services.runnerSpaces.assign(runner, space);
    out(`${r.name} works in: ${spaces(r)}.`);
  } else if (cmd === "unassign" && runner && space) {
    const r = await svc.services.runnerSpaces.unassign(runner, space);
    out(`${r.name} works in: ${spaces(r)}.`);
  } else if (cmd === "remove" && runner) {
    const r = await svc.services.runners.remove(runner);
    out(`Removed runner ${r.name} (${r.id}, registered by ${r.actor}); its spaces were: ${spaces(r)}. The name is free again.`);
  } else {
    const known = cmd === "show" || cmd === "assign" || cmd === "unassign" || cmd === "remove";
    const missing = !known ? null : !runner ? "<RUNNER>" : "<SPACE>";
    throw new ScaffoldError(
      "VALIDATION",
      missing ? `runner ${cmd} needs ${missing}.` : `Unknown command: runner ${args.filter(Boolean).join(" ")}`.trim(),
      "Use runner list, runner show <RUNNER>, runner assign <RUNNER> <SPACE>, runner unassign <RUNNER> <SPACE> or runner remove <RUNNER>.",
    );
  }
}
