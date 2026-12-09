/** How `PullRequestService.link` records a link. */
export interface LinkOptions {
  /**
   * The backfill from `metadata.pr` (GH-9, docs/suite/github.md §7): the link, and any auto link the
   * PR's fetch makes live, start with `acted_state` set to the PR's current automation state, so the
   * status automation doesn't act on old PRs; its entry says where the link came from.
   */
  backfill?: boolean;
}
