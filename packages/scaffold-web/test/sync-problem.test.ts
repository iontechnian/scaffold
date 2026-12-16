import { describe, expect, it } from "vitest";
import type { SyncReportDTO } from "../src/api/pull-requests";
import { localTime, syncProblem } from "../src/task-pull-requests/sync-problem";

const repo = (patch: Partial<SyncReportDTO["repos"][number]>): SyncReportDTO => ({
  skipped: null,
  repos: [{ repo: "acme/web", spaces: ["WEB"], outcome: "synced", pull_requests: 0, changed: 0, error: null, rate_limited_until: null, last_synced_at: null, ...patch }],
});

describe("sync now's outcome in the Pull requests section (GH-18)", () => {
  it("says nothing when the repo synced cleanly or was fresh", () => {
    for (const outcome of ["synced", "fresh"] as const) expect(syncProblem(repo({ outcome }))).toBeNull();
    expect(syncProblem({ skipped: null, repos: [] })).toBeNull();
  });

  it("shows a skipped pass with its message and hint", () => {
    expect(syncProblem({ skipped: { message: "GitHub isn't connected.", hint: "Connect it on the GitHub screen." }, repos: [] })).toBe("GitHub isn't connected. Connect it on the GitHub screen.");
    expect(syncProblem({ skipped: { message: "The token expired.", hint: null }, repos: [] })).toBe("The token expired.");
  });

  it("shows a rate limit until when, in the time given, or the server's message without a time", () => {
    const time = (iso: string) => `<${iso}>`;
    expect(syncProblem(repo({ outcome: "rate_limited", error: "Down to the reserve.", rate_limited_until: "2026-12-09T10:00:00Z" }), time)).toBe(
      "GitHub's rate limit stopped syncing acme/web; it syncs again after <2026-12-09T10:00:00Z>. The pull requests shown are as last synced.",
    );
    expect(syncProblem(repo({ outcome: "rate_limited", error: "Secondary limit" }))).toBe("Secondary limit. The pull requests shown are as last synced.");
  });

  it("says when another sync is running, and what GitHub withheld from a synced repo", () => {
    expect(syncProblem(repo({ outcome: "busy" }))).toBe("Another sync of acme/web is running; the pull requests update when it finishes.");
    expect(syncProblem(repo({ outcome: "synced", error: "GitHub withheld the checks of 2 pull requests" }))).toBe("Synced acme/web, with a gap: GitHub withheld the checks of 2 pull requests.");
  });

  it("gives a local time, with the date when it isn't today", () => {
    const now = new Date(2026, 11, 9, 12, 0);
    expect(localTime(new Date(2026, 11, 9, 15, 30).toISOString(), now)).not.toMatch(/2026/);
    expect(localTime(new Date(2026, 11, 10, 15, 30).toISOString(), now)).toMatch(/2026/);
  });

  it("shows a failed or stopped repo", () => {
    expect(syncProblem(repo({ outcome: "failed", error: "Bad credentials" }))).toBe("Syncing acme/web from GitHub failed: Bad credentials. The pull requests shown are as last synced.");
    expect(syncProblem(repo({ outcome: "failed", error: "Bad credentials." }))).toBe("Syncing acme/web from GitHub failed: Bad credentials. The pull requests shown are as last synced.");
    expect(syncProblem(repo({ outcome: "failed" }))).toBe("Syncing acme/web from GitHub failed. The pull requests shown are as last synced.");
    expect(syncProblem(repo({ outcome: "stopped" }))).toBe("The server stopped while syncing acme/web. Press Refresh again.");
  });
});
