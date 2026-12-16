import type { RunStageDTO } from "../../api";
import { shortId, usageBreakdown, usageLabel } from "../../runs/run-display";

/** A run's stages in order (runner.md §5): stage, status, model, session, usage and the runner's summary. */
export function RunStages({ stages }: { stages: readonly RunStageDTO[] }) {
  if (!stages.length) return <p className="settings-help small">No stages yet.</p>;
  return (
    <ol className="run-stages">
      {stages.map((s) => {
        const usage = usageLabel(s.usage);
        return (
          <li key={s.id} className="run-stage">
            <span className="run-stage-name">{s.stage}</span>
            <span className={`run-stage-status stage-${s.status}`}>{s.status}</span>
            {s.model && <span className="muted">{s.model}</span>}
            {s.session_id && (
              <code className="run-session" title={`Session ${s.session_id}`}>
                {shortId(s.session_id)}
              </code>
            )}
            {usage && (
              <span className="muted" title={usageBreakdown(s.usage)}>
                {usage}
              </span>
            )}
            {s.summary && <span className="run-stage-summary">{s.summary}</span>}
          </li>
        );
      })}
    </ol>
  );
}
