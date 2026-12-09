import type { TaskPullRequest } from "../../api";
import { CHECKS_LABEL, prBadgeState, REVIEW_LABEL } from "../../task-pull-requests/pr-display";
import { Icon, timeAgo } from "../../util";
import { PrStateBadge } from "./PrStateBadge";

interface Props {
  pr: TaskPullRequest;
  /** Whether the repo needs naming: only when the task's PRs come from more than one repo. */
  showRepo: boolean;
  /** Unlinks it (after the caller's confirm); absent while a change is in flight. */
  onUnlink?: () => void;
}

/**
 * One linked pull request in the task drawer (GH-12, github.md §5 and §10): `#number title` opening on
 * GitHub, its state, review decision and checks, then its head branch, author, last update and how it
 * was linked (from its branch, title or description, or by hand).
 */
export function PullRequestRow({ pr, showRepo, onUnlink }: Props) {
  return (
    <li className="pr-row">
      <div className="pr-row-head">
        <a className="pr-title" href={pr.url} target="_blank" rel="noopener noreferrer" title={`Open ${pr.repo}#${pr.number} on GitHub`}>
          <span className="pr-number">{showRepo ? `${pr.repo}#${pr.number}` : `#${pr.number}`}</span> {pr.title}
        </a>
        <span className="spacer" />
        <button className="icon-btn small" title="Unlink this pull request" aria-label={`Unlink PR #${pr.number}`} onClick={onUnlink} disabled={!onUnlink}>
          <Icon name="x" size={13} />
        </button>
      </div>
      <div className="pr-row-badges">
        <PrStateBadge state={prBadgeState(pr)} />
        {pr.review_decision && <span className={`pr-review review-${pr.review_decision}`}>{REVIEW_LABEL[pr.review_decision]}</span>}
        {pr.checks && (
          <span className={`pr-checks checks-${pr.checks}`}>
            <span className={`pr-checks-dot checks-${pr.checks}`} /> {CHECKS_LABEL[pr.checks]}
          </span>
        )}
      </div>
      <div className="pr-row-meta muted small">
        <code className="pr-branch" title={`${pr.head_branch} into ${pr.base_branch}`}>{pr.head_branch}</code>
        {pr.author && <span>by {pr.author}</span>}
        <span title={new Date(pr.updated_at).toLocaleString()}>updated {timeAgo(pr.updated_at)}</span>
        <span>{pr.linked === "auto" ? "linked automatically" : "linked by hand"}</span>
      </div>
    </li>
  );
}
