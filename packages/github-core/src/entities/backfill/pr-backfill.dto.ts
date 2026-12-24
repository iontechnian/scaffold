import type { AutomationState } from "../automation/automation-state.js";

/** Why the backfill left a `metadata.pr` value alone. */
export type PrBackfillSkipReason =
  /** The task already has a live link to the PR. */
  | "already_linked"
  /** Someone unlinked it from the task by hand; the backfill respects the tombstone. */
  | "unlinked"
  /** A PR of another repository than the task's space's (GitHub resolves the URL's owner/name to another repo, or to none it can read). */
  | "other_repo"
  /** Not a github.com pull request URL. */
  | "not_a_pull_request"
  /** Linking failed (GitHub has no such PR, say); `detail` says why. */
  | "failed";

/** What `scaffold github backfill [SPACE]` did (GH-9). Re-running it links nothing new. */
export interface PrBackfillReportDTO {
  /** The spaces it read (`complete` false when the space has 5000 tasks or more, the most one task query reads, so some may not have been read): every non-archived space with a repo, or the one asked for. */
  spaces: { space: string; repo: string; tasks_with_pr: number; complete: boolean }[];
  /** Links it made, with the state the automation then counts as handled. */
  linked: { task: string; pull_request: string; state: AutomationState }[];
  skipped: { task: string; value: string; reason: PrBackfillSkipReason; detail: string }[];
  /** True when the server stopped the run (it was shutting down) before every task was tried; running it again carries on. */
  stopped: boolean;
}
