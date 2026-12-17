import type { RunnerDTO } from "../../api";
import { timeAgo } from "../../util";
import { RunnerStatusBadge } from "./RunnerStatusBadge";
import { usd } from "../../runs/budget-display";

/** A budget as it reported it (RUN-12), or none. */
const budget = (n: number | null) => (n === null ? <span className="muted">none</span> : usd(n));

/** A runner's facts (runner.md §7): status, version, sandbox, budgets, last heartbeat, who registered it and when. */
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
        <dt>Budgets</dt>
        <dd>
          {budget(runner.run_budget_usd)} per run · {budget(runner.task_budget_usd)} per task
        </dd>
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
