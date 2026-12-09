import { automationState, type AutomationState } from "./automation-state.js";
import type { PullRequestState } from "../../api/github-api.types.js";

/**
 * A link's current value as the automation compares it with `acted_state` (github.md §7): its PR's
 * automation state while the link is live, `removed` once it is unlinked or dropped. Never the PR's
 * raw `state`, whose `open` would never equal `ready` or `draft`.
 */
export type LinkValue = AutomationState | "removed";

/** Pure: the current value of a link, from its `removed` and its PR's `state` and `draft`. */
export function linkValue(link: { removed: string | null }, pr: { state: PullRequestState; draft: boolean | number }): LinkValue {
  return link.removed !== null ? "removed" : automationState(pr);
}
