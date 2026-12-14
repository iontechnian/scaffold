import type { LinkedPullRequestDTO } from "./pull-request.dto.js";

/** How `PullRequestService.link` records a link. */
export interface LinkOptions {
  /**
   * The backfill from `metadata.pr` (GH-9, docs/suite/github.md §7): the link starts with
   * `acted_state` set to the PR's current automation state, so the status automation doesn't act on
   * old PRs, and so do the auto links the PR's fetch makes live when the PR is merged or closed (an
   * open PR's are acted on as a sync would); its entry says where the link came from. A live link or
   * a tombstone found in the link's transaction is left as it is, and the result says so (`left`).
   */
  backfill?: boolean;
}

/** What `link` answers; `left` only with `backfill`, when it found the link live or unlinked by hand and changed nothing. */
export type LinkResult = LinkedPullRequestDTO & { left?: "already_linked" | "unlinked" };
