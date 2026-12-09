import type { PullRequestDTO, TaskPullRequestView } from "./pull-request.dto.js";
import type { GitHubPullRequestsTable } from "./pull-request.table.js";
import type { PullRequestLinkSource } from "./task-pull-request.table.js";

/** A PR's readable link (D68): `github-pr://owner/repo/42`. */
export const readablePrLink = (row: Pick<GitHubPullRequestsTable, "owner" | "name" | "number">) => `github-pr://${row.owner}/${row.name}/${row.number}`;
/** A PR's stable link (D27, D68): `github-pr://ghp_...`, what activity stores. */
export const stablePrLink = (id: string) => `github-pr://${id}`;

/** A cached row as the service returns it. */
export function pullRequestDto(row: GitHubPullRequestsTable): PullRequestDTO {
  return {
    id: row.id,
    uri: readablePrLink(row),
    repo: `${row.owner}/${row.name}`,
    number: row.number,
    url: row.url,
    title: row.title,
    state: row.state,
    draft: row.draft === 1,
    review_decision: row.review_decision,
    checks: row.checks,
    head_branch: row.head_branch,
    base_branch: row.base_branch,
    author: row.author,
    merged_at: row.merged_at,
    closed_at: row.closed_at,
    updated_at: row.gh_updated_at,
    synced_at: row.synced_at,
  };
}

/** A cached row linked to a task, as get_task lists it. */
export function taskPullRequestView(row: GitHubPullRequestsTable, linked: PullRequestLinkSource): TaskPullRequestView {
  return {
    uri: readablePrLink(row),
    repo: `${row.owner}/${row.name}`,
    number: row.number,
    url: row.url,
    title: row.title,
    state: row.state,
    draft: row.draft === 1,
    review_decision: row.review_decision,
    checks: row.checks,
    head_branch: row.head_branch,
    base_branch: row.base_branch,
    author: row.author,
    merged_at: row.merged_at,
    updated_at: row.gh_updated_at,
    linked,
  };
}
