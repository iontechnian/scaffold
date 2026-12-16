// `scaffold-admin run ...`: an admin ends a run whose runner can't, its token lost or revoked (RUN-16,
// decisions.md D80), so the runner can then be removed (`runner remove`). Kept apart from admin.ts so
// the CLI's groups stay one dispatch line each there.
import { ScaffoldError } from "@scaffold/platform-core";
import { endRunShape, type Services } from "@scaffold/runner-core";
import { z } from "zod";

export const RUN_USAGE = `  scaffold-admin run end <RUN> --reason "..." [--status parked|failed|closed|merged] [--stage failed|skipped]
      End another runner's open run when the runner can't (its token lost or revoked; refused while
      it is online). --status defaults to parked; --stage ends a stage still running with it.`;

/** The options `run end` reads, merged into admin.ts's `parseArgs`. */
export const RUN_OPTIONS = {
  status: { type: "string" },
  reason: { type: "string" },
  stage: { type: "string" },
} as const;

type Out = (line: string) => void;
const endRun = z.object(endRunShape);
const HINT = 'Use run end <RUN> --reason "..." [--status parked|failed|closed|merged] [--stage failed|skipped].';

/** Runs `run <cmd> ...`; `args` are the words after `run`. */
export async function runRunCommand(
  svc: { services: Pick<Services, "runs"> },
  args: readonly (string | undefined)[],
  opts: { status?: string; reason?: string; stage?: string },
  out: Out = console.log,
): Promise<void> {
  const [cmd, run, extra] = args;
  if (cmd === "end" && run && extra !== undefined) {
    throw new ScaffoldError("VALIDATION", `run end takes one run; got "${run}" and "${extra}".`, "End each run with its own run end command.");
  } else if (cmd === "end" && run) {
    const parsed = endRun.safeParse({ status: opts.status, reason: opts.reason, stage_status: opts.stage });
    if (!parsed.success) {
      const field = String(parsed.error.issues[0]!.path[0]);
      const flag = field === "stage_status" ? "stage" : field;
      const given = opts[flag as keyof typeof opts];
      throw new ScaffoldError("VALIDATION", given === undefined ? `run end needs --${flag}.` : `run end: --${flag} "${given}" is not valid.`, HINT);
    }
    const r = await svc.services.runs.end(run, parsed.data);
    out(`Ended run ${r.attempt} of ${r.task.ref ?? r.task.id} (${r.id}) as ${r.status}, for runner ${r.runner.name}.`);
  } else {
    throw new ScaffoldError(
      "VALIDATION",
      cmd === "end" ? "run end needs <RUN>." : `Unknown command: run ${args.filter(Boolean).join(" ")}`.trim(),
      HINT,
    );
  }
}
