import { describe, expect, it } from "vitest";
import type { SyncReportDTO } from "../src/api/pull-requests";
import { syncProblem } from "../src/task-pull-requests/sync-problem";

const repo = (patch: Partial<SyncReportDTO["repos"][number]>): SyncReportDTO => ({
  skipped: null,
  repos: [{ repo: "acme/web", spaces: ["WEB"], outcome: "synced", pull_requests: 0, changed: 0, error: null, rate_limited_until: null, last_synced_at: null, ...patch }],
});

describe("sync now's outcome in the Pull requests section (GH-18)", () => {
  it("says nothing when the repo synced, was fresh or is being synced elsewhere", () => {
    for (const outcome of ["synced", "fresh", "busy"] as const) expect(syncProblem(repo({ outcome }))).toBeNull();
    expect(syncProblem({ skipped: null, repos: [] })).toBeNull();
  });

  it("shows a skipped pass with its message and hint", () => {
    expect(syncProblem({ skipped: { message: "GitHub isn't connected.", hint: "Connect it on the GitHub screen." }, repos: [] })).toBe("GitHub isn't connected. Connect it on the GitHub screen.");
    expect(syncProblem({ skipped: { message: "The token expired.", hint: null }, repos: [] })).toBe("The token expired.");
  });

  it("shows a rate limit with the server's message, or until when", () => {
    expect(syncProblem(repo({ outcome: "rate_limited", error: "Down to the reserve.", rate_limited_until: "2026-12-09T10:00:00Z" }))).toBe("Down to the reserve.");
    expect(syncProblem(repo({ outcome: "rate_limited", rate_limited_until: "2026-12-09T10:00:00Z" }))).toBe(
      "GitHub's rate limit stopped syncing acme/web until 2026-12-09T10:00:00Z. The pull requests shown are as last synced.",
    );
  });

  it("shows a failed or stopped repo", () => {
    expect(syncProblem(repo({ outcome: "failed", error: "Bad credentials" }))).toBe("Syncing acme/web from GitHub failed: Bad credentials. The pull requests shown are as last synced.");
    expect(syncProblem(repo({ outcome: "failed", error: "Bad credentials." }))).toBe("Syncing acme/web from GitHub failed: Bad credentials. The pull requests shown are as last synced.");
    expect(syncProblem(repo({ outcome: "failed" }))).toBe("Syncing acme/web from GitHub failed. The pull requests shown are as last synced.");
    expect(syncProblem(repo({ outcome: "stopped" }))).toBe("The server stopped while syncing acme/web. Press Refresh again.");
  });
});
