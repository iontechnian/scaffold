import type { ChecksState, GitHubPullRequest, PullRequestState, ReviewDecision } from "./github-api.types.js";

/** The fields `FetchGitHubApi` asks GraphQL for on every pull request; `GraphQlPullRequest` is their shape. */
export const PULL_REQUEST_FIELDS = `
  number url title body state isDraft updatedAt mergedAt closedAt
  headRefName baseRefName
  author { login }
  reviewDecision
  repository { databaseId name owner { login } }
  commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
`;

/** A pull request as GraphQL returns `PULL_REQUEST_FIELDS`. */
export interface GraphQlPullRequest {
  number: number;
  url: string;
  title: string;
  body: string | null;
  state: "OPEN" | "CLOSED" | "MERGED";
  isDraft: boolean;
  updatedAt: string;
  mergedAt: string | null;
  closedAt: string | null;
  headRefName: string;
  baseRefName: string;
  author: { login: string } | null;
  reviewDecision: "APPROVED" | "CHANGES_REQUESTED" | "REVIEW_REQUIRED" | null;
  repository: { databaseId: number; name: string; owner: { login: string } };
  commits: { nodes: ({ commit: { statusCheckRollup: { state: string } | null } } | null)[] | null } | null;
}

const STATES: Record<GraphQlPullRequest["state"], PullRequestState> = { OPEN: "open", CLOSED: "closed", MERGED: "merged" };

const REVIEW: Record<NonNullable<GraphQlPullRequest["reviewDecision"]>, ReviewDecision> = {
  APPROVED: "approved",
  CHANGES_REQUESTED: "changes_requested",
  REVIEW_REQUIRED: "review_required",
};

/** `statusCheckRollup.state` to the cached `checks` (github.md §5): SUCCESS; FAILURE or ERROR; PENDING or EXPECTED; none. */
export function checksState(rollup: string | null | undefined): ChecksState | null {
  switch (rollup) {
    case "SUCCESS":
      return "passing";
    case "FAILURE":
    case "ERROR":
      return "failing";
    case "PENDING":
    case "EXPECTED":
      return "pending";
    default:
      return null;
  }
}

/** A GraphQL pull request to the port's `GitHubPullRequest`. Pure. */
export function normalizePullRequest(pr: GraphQlPullRequest): GitHubPullRequest {
  const head = pr.commits?.nodes?.[0]?.commit.statusCheckRollup ?? null;
  return {
    repo_id: String(pr.repository.databaseId),
    owner: pr.repository.owner.login,
    name: pr.repository.name,
    number: pr.number,
    url: pr.url,
    title: pr.title,
    body: pr.body ?? "",
    state: STATES[pr.state],
    draft: pr.isDraft,
    head_branch: pr.headRefName,
    base_branch: pr.baseRefName,
    author: pr.author?.login ?? null,
    review_decision: pr.reviewDecision ? REVIEW[pr.reviewDecision] : null,
    checks: checksState(head?.state),
    merged_at: pr.mergedAt,
    closed_at: pr.closedAt,
    updated_at: pr.updatedAt,
  };
}
