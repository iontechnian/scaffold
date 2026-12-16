import type { RunDTO } from "../../api";
import { prLabel, shortId, usageBreakdown, usageLabel } from "../../runs/run-display";
import { timeAgo } from "../../util";
import { RunStages } from "./RunStages";
import { RunStatusBadge } from "./RunStatusBadge";

/**
 * One run of a task in the drawer (runner.md §7): attempt, status (`waiting` while its PR waits for
 * the person), runner, PR, build session, total tokens and cost, its stages and the decisions taken.
 */
export function RunCard({ run }: { run: RunDTO }) {
  const usage = usageLabel(run.usage);
  return (
    <li className={`run-card${run.open ? " open" : ""}`}>
      <div className="run-row-head">
        <b>Attempt {run.attempt}</b>
        <RunStatusBadge status={run.status} />
        <span className="spacer" />
        {usage && (
          <span className="run-usage" title={usageBreakdown(run.usage)}>
            {usage}
          </span>
        )}
      </div>
      <div className="run-row-meta">
        <span>
          on <b>{run.runner.name}</b>
        </span>
        <span title={new Date(run.opened_at).toLocaleString()}>opened {timeAgo(run.opened_at)}</span>
        {run.ended_at && <span title={new Date(run.ended_at).toLocaleString()}>ended {timeAgo(run.ended_at)}</span>}
        {run.pr && (
          <a href={run.pr} target="_blank" rel="noreferrer">
            {prLabel(run.pr)}
          </a>
        )}
        {run.build_session_id && (
          <span>
            build session{" "}
            <code className="run-session" title={run.build_session_id}>
              {shortId(run.build_session_id)}
            </code>
          </span>
        )}
      </div>
      <RunStages stages={run.stages} />
      {run.decisions.length > 0 && (
        <ul className="run-decisions" aria-label="Decisions">
          {run.decisions.map((d) => (
            <li key={d.id}>
              <span className="run-decision">{d.point.replace(/_/g, " ")}: <b>{d.decision}</b></span> <span className="muted">{d.reason}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
