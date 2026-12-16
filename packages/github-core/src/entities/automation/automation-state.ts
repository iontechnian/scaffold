import type { PullRequestState } from "../../api/github-api.types.js";

/**
 * A pull request's state as the automation sees it (docs/suite/github.md §5 and §7, decisions.md
 * D67): `draft` (open and a draft), `ready` (open, not a draft), `merged` or `closed`. `state` alone
 * can't tell a draft from a PR ready for review, and `draft` says nothing once it is merged or closed.
 */
export type AutomationState = "draft" | "ready" | "merged" | "closed";

/** Pure: the automation state of a PR, from its `state` and `draft` (a boolean, or the cache's 0/1). */
export function automationState(pr: { state: PullRequestState; draft: boolean | number }): AutomationState {
  if (pr.state === "merged") return "merged";
  if (pr.state === "closed") return "closed";
  return pr.draft ? "draft" : "ready";
}
