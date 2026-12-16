import type { RunStatus } from "../../api";
import { RUN_STATUS_LABEL } from "../../runs/run-display";

/** A run's status as a pill (docs/suite/runner.md §5), coloured by `--run-<status>` in styles/runners.css. */
export function RunStatusBadge({ status }: { status: RunStatus }) {
  return <span className={`run-status run-${status}`}>{RUN_STATUS_LABEL[status]}</span>;
}
