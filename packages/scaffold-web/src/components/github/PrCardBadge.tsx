import type { TaskPrSummary } from "../../api";
import { prSummaryTitle } from "../../task-pull-requests/pr-display";
import { PrIcon } from "./PrIcon";

/**
 * A card's or list row's PR badge (GH-12, github.md §5): the most active linked PR's state as a small
 * icon in its colour, the count when there are several, and a dot for its checks (failing or pending).
 */
export function PrCardBadge({ summary }: { summary: TaskPrSummary }) {
  return (
    <span className={`chip pr-chip pr-${summary.state}`} title={prSummaryTitle(summary)} aria-label={prSummaryTitle(summary)}>
      <PrIcon state={summary.state} size={12} />
      {summary.count > 1 && <span>{summary.count}</span>}
      {summary.checks && summary.checks !== "passing" && <span className={`pr-checks-dot checks-${summary.checks}`} />}
    </span>
  );
}
