// Story fixtures: a task's linked pull requests, as get_task's `pull_requests` lists them (GH-12).
import type { TaskPrSummary, TaskPullRequest } from "../../api";
import type { SyncReportDTO } from "../../api/pull-requests";

export function pullRequest(patch: Partial<TaskPullRequest> & Pick<TaskPullRequest, "number">): TaskPullRequest {
  const repo = patch.repo ?? "acme/web";
  return {
    uri: `github-pr://${repo}/${patch.number}`,
    repo,
    url: `https://github.com/${repo}/pull/${patch.number}`,
    title: "Sign-in with magic link",
    state: "open",
    draft: false,
    review_decision: null,
    checks: null,
    head_branch: `WEB-2-sign-in-with-magic-link`,
    base_branch: "main",
    author: "octocat",
    merged_at: null,
    updated_at: "2026-12-09T09:30:00.000Z",
    linked: "auto",
    ...patch,
  };
}

/** One PR in each state, with each review decision and checks state among them. */
export const pullRequestsInEveryState: TaskPullRequest[] = [
  pullRequest({ number: 41, title: "Magic link: email template", draft: true, checks: "pending", head_branch: "WEB-2-email-template" }),
  pullRequest({ number: 42, title: "Magic link: token endpoint", review_decision: "review_required", checks: "failing", linked: "manual", author: "sam" }),
  pullRequest({ number: 43, title: "Magic link: sign-in form", review_decision: "approved", checks: "passing" }),
  pullRequest({ number: 44, title: "Magic link: rate limits", review_decision: "changes_requested", checks: "failing" }),
  pullRequest({ number: 38, title: "Magic link: first try", state: "merged", merged_at: "2026-12-05T10:00:00.000Z", review_decision: "approved", checks: "passing", updated_at: "2026-12-05T10:00:00.000Z" }),
  pullRequest({ number: 36, title: "Magic link via SMS (dropped)", state: "closed", checks: null, author: null, updated_at: "2026-11-28T16:00:00.000Z", linked: "manual" }),
];

/** pr_summary for each card badge state. */
export const prSummaries: Record<TaskPrSummary["state"], TaskPrSummary> = {
  open: { count: 1, state: "open", checks: "passing" },
  draft: { count: 1, state: "draft", checks: "pending" },
  merged: { count: 1, state: "merged", checks: "passing" },
  closed: { count: 1, state: "closed", checks: null },
};

/** A sync now answer for WEB's repo, acme/web (GH-18): `synced` by default; pass another outcome and its fields. */
export function syncReport(patch: Partial<SyncReportDTO["repos"][number]> = {}): SyncReportDTO {
  return {
    skipped: null,
    repos: [{ repo: "acme/web", spaces: ["WEB"], outcome: "synced", pull_requests: 3, changed: 1, error: null, rate_limited_until: null, last_synced_at: "2026-12-09T09:31:00.000Z", ...patch }],
  };
}
