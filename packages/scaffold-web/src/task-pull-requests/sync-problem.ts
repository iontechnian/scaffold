import type { SyncReportDTO } from "../api/pull-requests";

/** A time as the person reads it: local, hours and minutes (and the date when it isn't today). */
export function localTime(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === now.toDateString() ? time : `${d.toLocaleDateString()} ${time}`;
}

/**
 * What the drawer's Pull requests section shows after its Refresh ran sync now (GH-18, github.md §6):
 * null when the space's repo synced cleanly or was synced moments ago (`fresh`); otherwise what
 * happened, with what to do. A skipped pass (GitHub not connected, its token locked or expired) gives
 * the server's message and hint; a rate-limited repo says until when, in local time; a failed or stopped
 * one its error; a busy one (another process syncing it) that the PRs update when that pass ends; a
 * synced one with an error, what GitHub withheld.
 */
export function syncProblem(report: SyncReportDTO, time: (iso: string) => string = localTime): string | null {
  if (report.skipped) return [report.skipped.message, report.skipped.hint].filter(Boolean).join(" ");
  for (const r of report.repos) {
    switch (r.outcome) {
      case "rate_limited":
        return r.rate_limited_until
          ? `GitHub's rate limit stopped syncing ${r.repo}; it syncs again after ${time(r.rate_limited_until)}. The pull requests shown are as last synced.`
          : `${sentence(r.error ?? `GitHub's rate limit stopped syncing ${r.repo}`)} The pull requests shown are as last synced.`;
      case "failed":
        return `${sentence(`Syncing ${r.repo} from GitHub failed${r.error ? `: ${r.error}` : ""}`)} The pull requests shown are as last synced.`;
      case "stopped":
        return `The server stopped while syncing ${r.repo}. Press Refresh again.`;
      case "busy":
        return `Another sync of ${r.repo} is running; the pull requests update when it finishes.`;
      case "synced":
        // A clean sync says nothing; the next repo is looked at.
        if (r.error) return `Synced ${r.repo}, with a gap: ${sentence(r.error)}`;
    }
  }
  return null;
}

/** Ends a message with a full stop unless it already ends a sentence. */
const sentence = (s: string) => (/[.!?]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);
