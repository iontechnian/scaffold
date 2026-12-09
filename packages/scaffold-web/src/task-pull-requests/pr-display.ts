import type { TaskPrSummary, TaskPullRequest } from "../api";

/** What a PR badge shows: GitHub's four states, a draft being an open PR not yet ready for review. */
export type PrBadgeState = TaskPrSummary["state"];

/** A linked PR's badge state (github.md §5): `draft` for an open draft, else its state. */
export const prBadgeState = (pr: Pick<TaskPullRequest, "state" | "draft">): PrBadgeState => (pr.state === "open" && pr.draft ? "draft" : pr.state);

export const PR_STATE_LABEL: Record<PrBadgeState, string> = { open: "Open", draft: "Draft", merged: "Merged", closed: "Closed" };

export const REVIEW_LABEL: Record<NonNullable<TaskPullRequest["review_decision"]>, string> = {
  approved: "Approved",
  changes_requested: "Changes requested",
  review_required: "Review required",
};

export const CHECKS_LABEL: Record<NonNullable<TaskPullRequest["checks"]>, string> = { passing: "Checks passing", failing: "Checks failing", pending: "Checks pending" };

/** A card badge's tooltip, e.g. "2 pull requests · most active: Open, checks failing". */
export function prSummaryTitle(s: TaskPrSummary): string {
  const what = s.count === 1 ? "Pull request" : `${s.count} pull requests · most active`;
  return `${what}: ${PR_STATE_LABEL[s.state]}${s.checks ? `, ${CHECKS_LABEL[s.checks].toLowerCase()}` : ""}`;
}

/**
 * The confirm text for unlinking (github.md §5): an auto-linked PR stays unlinked across syncs (a
 * tombstone) until someone links it by hand again, so the person is told before they press OK.
 */
export function unlinkConfirmText(pr: Pick<TaskPullRequest, "number" | "linked">, taskRef: string): string {
  const base = `Unlink PR #${pr.number} from ${taskRef}?`;
  return pr.linked === "auto"
    ? `${base} It was linked automatically from its branch, title or description; once unlinked, syncing from GitHub won't link it again. You can link it again by hand.`
    : `${base} You can link it again by hand.`;
}

/** The text of the drawer's link field as the routes take it: a number ("#42" or "42"), "owner/repo#42", a URL or a github-pr:// link. */
export const pullRequestInput = (text: string) => text.trim().replace(/^#(?=\d+$)/, "");

/**
 * Of the PRs the drawer hides after unlinking them, those a reread still lists (a reread started
 * before the unlink); the rest are gone from the task and needn't be hidden any more. The same set
 * when nothing changed, so React keeps its state.
 */
export function stillListed(hidden: ReadonlySet<string>, listed: readonly Pick<TaskPullRequest, "uri">[] | undefined): ReadonlySet<string> {
  if (!hidden.size) return hidden;
  const uris = new Set((listed ?? []).map((p) => p.uri));
  const kept = [...hidden].filter((u) => uris.has(u));
  return kept.length === hidden.size ? hidden : new Set(kept);
}
