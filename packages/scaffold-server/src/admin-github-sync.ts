// `scaffold-admin github sync [SPACE]`: sync pull requests now (GH-7, docs/suite/github.md §6,
// decisions.md D66), and the per-repo sync state `github status` prints. Kept apart from
// admin-github.ts, the connection's commands, which dispatches here.
import { settlePrAutomation, type AutomationHandle, type AutomationHostServices, type RepoSyncResultDTO, type RepoSyncStatusDTO, type Services, type SyncReportDTO } from "@scaffold/github-core";

export const GITHUB_SYNC_USAGE = `  scaffold-admin github sync [SPACE]     Sync pull requests from GitHub now (every space's repo, or one space's);
      a repo synced in the last 30 seconds is skipped. The server also syncs every
      SCAFFOLD_GITHUB_SYNC_INTERVAL seconds (default 120, 0 turns it off).`;

type Out = (line: string) => void;

const at = (t: string | null) => t?.slice(0, 19).replace("T", " ") ?? "never";

const OUTCOME: Record<RepoSyncResultDTO["outcome"], (r: RepoSyncResultDTO) => string> = {
  synced: (r) => `synced, ${r.pull_requests} pull request${r.pull_requests === 1 ? "" : "s"} read, ${r.changed} changed`,
  fresh: (r) => `skipped, synced at ${at(r.last_synced_at)} (less than 30 seconds ago)`,
  busy: () => "skipped, another process is syncing it",
  rate_limited: (r) => `rate limited until ${at(r.rate_limited_until)}`,
  failed: () => "failed",
  stopped: () => "stopped",
};

/** Prints what a pass did, one line per repo. */
export function describeSyncReport(report: SyncReportDTO, out: Out): void {
  if (report.skipped) {
    out(`Nothing synced: ${report.skipped.message}${report.skipped.hint ? `\n  ${report.skipped.hint}` : ""}`);
    return;
  }
  if (!report.repos.length) out("No space has a GitHub repo; set one with `scaffold-admin github repo set <SPACE> <owner/name>`.");
  for (const r of report.repos) {
    out(`${r.repo} (${r.spaces.join(", ")}): ${OUTCOME[r.outcome](r)}`);
    if (r.error) out(`  ${r.error}`);
  }
}

/** Prints each repo's sync state, under `github status`. */
export function describeRepoSync(repos: readonly RepoSyncStatusDTO[] | undefined, out: Out): void {
  if (!repos?.length) return;
  out("  repos:");
  for (const r of repos) {
    const limited = r.rate_limited_until ? `, rate limited until ${at(r.rate_limited_until)}` : "";
    out(`    ${r.repo} (${r.spaces.join(", ")}): last synced ${at(r.last_synced_at)}${r.syncing ? ", syncing now" : ""}${limited}`);
    if (r.last_error) out(`      ${r.last_error}`);
  }
}

/** Runs `github sync [SPACE]`, then the PR automation with the CLI's handle (GH-8, github.md §7). */
export async function runGitHubSyncCommand<S extends AutomationHostServices & Pick<Services, "pullRequestSync">>(svc: AutomationHandle<S>, space: string | undefined, out: Out): Promise<void> {
  describeSyncReport(await svc.services.pullRequestSync.syncNow({ space }), out);
  const moved = (await settlePrAutomation(svc, (m) => out(m)))?.moved ?? [];
  for (const m of moved) out(`${m.task} moved to ${m.to} (its pull requests)`);
}
