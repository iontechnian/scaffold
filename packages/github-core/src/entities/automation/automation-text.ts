import type { LinkEvent } from "./automation-rules.js";

/**
 * What the GitHub persona writes on a task (github.md §7): each text starts with what happened to
 * the PR ("PR #42 merged"), then what that did.
 */
export function eventText(e: LinkEvent): string {
  switch (e.value) {
    case "merged":
      return `PR #${e.number} merged`;
    case "closed":
      return `PR #${e.number} was closed without merging`;
    case "removed":
      return `PR #${e.number} is no longer linked`;
    case "ready":
      return `PR #${e.number} is ready for review`;
    case "draft":
      return `PR #${e.number} is a draft`;
  }
}

export const movedToReviewText = (e: LinkEvent) => `${eventText(e)}, so the task moves to review (process setting pr_opened_moves_to_review).`;

export const movedToDoneText = (e: LinkEvent) => `${eventText(e)}; every pull request linked to the task is merged or closed, so it moves to done (process setting pr_merged_moves_to_done).`;

export const closedUnmergedText = (number: number) => `PR #${number} was closed without merging.`;

/** The comment left when the evidence gate refuses the move to review (D46: GitHub never overrides it). */
export const evidenceNeededText = (e: LinkEvent, spaceKey: string, ref: string) =>
  `${eventText(e)}, but ${spaceKey} requires evidence before review; add it with add_evidence (task: "${ref}"), then move the task.`;
