import type { AutomationState } from "../automation/automation-state.js";
import type { RefSource } from "./pr-matching.js";

/**
 * How pull request entries read in a task's history (docs/suite/github.md §5, decisions.md D65): one
 * entry per linked task, each naming the PR by number. Title, review and checks changes aren't logged
 * (D65 (4)); the cache's own entries, with the PR as subject, are written by `PullRequestService`.
 */

const BY: Record<RefSource, string> = { branch: "its branch name", title: "its title", body: "its description" };

/** An auto link made, or made live again, because the PR names the task. */
export const autoLinkedSummary = (number: number, task: string, source: RefSource) => `PR #${number} linked to ${task} by ${BY[source]}`;

/** An auto link whose ref left the PR. */
export const droppedSummary = (number: number, task: string) => `PR #${number} unlinked from ${task}: its branch name, title and description no longer name it`;

export const manualLinkSummary = (who: string, number: number, task: string) => `${who} linked PR #${number} to ${task}`;

/** A link the backfill made from the PR URL the task recorded in `metadata.pr` (GH-9). */
export const backfillLinkSummary = (who: string, number: number, task: string) => `${who} linked PR #${number} to ${task} from its metadata.pr`;

/** A live auto link someone linked by hand: it stays, now manual, so sync never drops it. */
export const manualFromAutoSummary = (who: string, number: number, task: string) => `${who} linked PR #${number} to ${task} by hand (it was linked automatically)`;

export const unlinkSummary = (who: string, number: number, task: string) => `${who} unlinked PR #${number} from ${task}`;

/** A change of the PR's automation state, or null when it isn't one (the same state). */
export function transitionSummary(number: number, from: AutomationState, to: AutomationState): string | null {
  if (from === to) return null;
  if (to === "merged") return `PR #${number} merged`;
  if (to === "closed") return `PR #${number} closed without merging`;
  if (from === "merged" || from === "closed") return `PR #${number} reopened${to === "draft" ? " as a draft" : ""}`;
  return to === "ready" ? `PR #${number} is ready for review` : `PR #${number} was turned back into a draft`;
}
