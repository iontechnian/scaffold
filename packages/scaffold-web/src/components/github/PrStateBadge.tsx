import { PR_STATE_LABEL, type PrBadgeState } from "../../task-pull-requests/pr-display";
import { PrIcon } from "./PrIcon";

/** A pull request's state as a pill, in GitHub's colours (`--pr-<state>` in styles/github.css): draft, open, merged or closed. */
export function PrStateBadge({ state }: { state: PrBadgeState }) {
  return (
    <span className={`pr-state pr-${state}`}>
      <PrIcon state={state} size={12} /> {PR_STATE_LABEL[state]}
    </span>
  );
}
