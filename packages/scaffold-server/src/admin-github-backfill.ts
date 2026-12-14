// `scaffold-admin github backfill [SPACE]`: links the pull requests older tasks recorded in
// `metadata.pr` (GH-9, docs/suite/github.md §7 and §9). Kept apart from admin-github.ts, which
// dispatches here. The links start handled, so the status automation doesn't act on them, and the
// command doesn't run it.
import type { BackfillTaskerServices, PrBackfillReportDTO, Services } from "@scaffold/github-core";

export const GITHUB_BACKFILL_USAGE = `  scaffold-admin github backfill [SPACE] Link the pull requests tasks recorded in metadata.pr (every space with a
      repo, or one space's): github.com PR URLs, one or a list; URLs of other repos are skipped, and running it again changes nothing.
      Its links don't move tasks, whatever the space's PR automation settings.`;

type Out = (line: string) => void;

const REASON: Record<PrBackfillReportDTO["skipped"][number]["reason"], string> = {
  already_linked: "already linked",
  unlinked: "unlinked by hand",
  other_repo: "another repo",
  not_a_pull_request: "not a pull request URL",
  failed: "failed",
};

/** Prints what the backfill did: the spaces, one line per link made, and the skipped values by reason. */
export function describeBackfillReport(report: PrBackfillReportDTO, out: Out): void {
  if (!report.spaces.length) return out("No non-archived space has a GitHub repo; set one with `scaffold-admin github repo set <SPACE> <owner/name>`.");
  for (const s of report.spaces) {
    out(`${s.space} (${s.repo}): ${s.tasks_with_pr} task${s.tasks_with_pr === 1 ? "" : "s"} with metadata.pr`);
    if (!s.complete) out(`  it has 5000 tasks or more, the most one query reads: some tasks may not have been backfilled`);
  }
  for (const l of report.linked) out(`linked ${l.pull_request} to ${l.task} (${l.state})`);
  for (const s of report.skipped) out(`skipped ${s.task} ${s.value}: ${REASON[s.reason]}${s.reason === "already_linked" ? "" : ` (${s.detail})`}`);
  const already = report.skipped.filter((s) => s.reason === "already_linked").length;
  out(`${report.linked.length} linked, ${report.skipped.length} skipped${already ? ` (${already} already linked)` : ""}.`);
}

/** Runs `github backfill [SPACE]` with the CLI's handle, whose Tasker services the backfill reads tasks through. */
export async function runGitHubBackfillCommand<S extends BackfillTaskerServices & Pick<Services, "prBackfill">>(svc: { services: S }, space: string | undefined, out: Out): Promise<void> {
  describeBackfillReport(await svc.services.prBackfill.run(svc.services, { space }), out);
}
