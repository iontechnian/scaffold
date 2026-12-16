import type { RunnerDTO } from "../../api";
import { timeAgo } from "../../util";
import { RunnerStatusBadge } from "./RunnerStatusBadge";

/** A runner's facts (runner.md §7): status, version, sandbox, last heartbeat, who registered it and when. */
export function RunnerSummary({ runner }: { runner: RunnerDTO }) {
  return (
    <div className={`runner-summary runner-${runner.status}`}>
      <div className="runner-summary-head">
        <h2 className="runner-name">{runner.name}</h2>
        <RunnerStatusBadge status={runner.status} />
      </div>
      <dl className="runner-facts">
        <dt>Version</dt>
        <dd>{runner.version}</dd>
        <dt>Sandbox</dt>
        <dd>{runner.sandbox ?? <span className="muted">not given</span>}</dd>
        <dt>Last heartbeat</dt>
        <dd title={new Date(runner.last_heartbeat_at).toLocaleString()}>{timeAgo(runner.last_heartbeat_at)}</dd>
        <dt>Registered</dt>
        <dd>
          by <b>{runner.actor}</b> · {timeAgo(runner.registered_at)}
        </dd>
      </dl>
    </div>
  );
}
