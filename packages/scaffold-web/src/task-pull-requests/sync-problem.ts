import type { SyncReportDTO } from "../api/pull-requests";

/**
 * What the drawer's Pull requests section shows after its Refresh ran sync now (GH-18, github.md §6):
 * null when the space's repo synced, was synced moments ago (`fresh`) or is being synced by another
 * process (`busy`); otherwise why it wasn't, with what to do. A skipped pass (GitHub not connected, its
 * token locked or expired) gives the server's message and hint; a rate-limited, failed or stopped repo
 * gives its error.
 */
export function syncProblem(report: SyncReportDTO): string | null {
  if (report.skipped) return [report.skipped.message, report.skipped.hint].filter(Boolean).join(" ");
  for (const r of report.repos) {
    switch (r.outcome) {
      case "rate_limited":
        return r.error ?? `GitHub's rate limit stopped syncing ${r.repo}${r.rate_limited_until ? ` until ${r.rate_limited_until}` : ""}. The pull requests shown are as last synced.`;
      case "failed":
        return `${sentence(`Syncing ${r.repo} from GitHub failed${r.error ? `: ${r.error}` : ""}`)} The pull requests shown are as last synced.`;
      case "stopped":
        return `The server stopped while syncing ${r.repo}. Press Refresh again.`;
    }
  }
  return null;
}

/** Ends a message with a full stop unless it already ends a sentence. */
const sentence = (s: string) => (/[.!?]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);
