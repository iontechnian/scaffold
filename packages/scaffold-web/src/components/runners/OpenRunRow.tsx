import type { RunDTO } from "../../api";
import { currentStage, prLabel, usageBreakdown, usageLabel } from "../../runs/run-display";
import { timeAgo } from "../../util";
import { RunStatusBadge } from "./RunStatusBadge";

interface Props {
  run: RunDTO;
  onOpenTask: (ref: string) => void;
}

/** One open run on the runner page: its task, attempt, status, current stage, PR and usage so far. */
export function OpenRunRow({ run, onOpenTask }: Props) {
  const stage = currentStage(run);
  const usage = usageLabel(run.usage);
  return (
    <li className="run-row">
      <div className="run-row-head">
        {run.task.ref ? (
          <button className="link run-task" onClick={() => onOpenTask(run.task.ref!)}>
            <span className="ref">{run.task.ref}</span> {run.task.title}
          </button>
        ) : (
          <span className="muted">Deleted task {run.task.id}</span>
        )}
        <span className="spacer" />
        <RunStatusBadge status={run.status} />
      </div>
      <div className="run-row-meta">
        <span>Attempt {run.attempt}</span>
        {stage && (
          <span>
            {stage.stage} <span className={`run-stage-status stage-${stage.status}`}>{stage.status}</span>
          </span>
        )}
        {run.pr && (
          <a href={run.pr} target="_blank" rel="noreferrer">
            {prLabel(run.pr)}
          </a>
        )}
        {usage && <span title={usageBreakdown(run.usage)}>{usage}</span>}
        <span className="muted" title={new Date(run.updated_at).toLocaleString()}>
          updated {timeAgo(run.updated_at)}
        </span>
      </div>
    </li>
  );
}
