import type { RunnerStatus } from "../../api";

/** A runner's status: online while its last heartbeat is at most 90 seconds old, else offline (runner.md §7). */
export function RunnerStatusBadge({ status }: { status: RunnerStatus }) {
  return (
    <span className={`runner-status runner-${status}`}>
      <span className="runner-status-dot" aria-hidden="true" />
      {status === "online" ? "Online" : "Offline"}
    </span>
  );
}
