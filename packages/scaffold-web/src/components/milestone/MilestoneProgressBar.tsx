import type { MilestoneProgress } from "../../api";

/** done of total as a bar and a count; cancelled tasks count in neither (SCAFF-3). */
export function MilestoneProgressBar({ progress: { done, total } }: { progress: MilestoneProgress }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="milestone-progress" title={`${done} of ${total} tasks done (${pct}%)`}>
      <div className="milestone-bar" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label="Tasks done">
        <div className="milestone-bar-fill" style={{ width: `${pct}%` }} />
      </div>
      <span className="milestone-count">
        {done}/{total}
      </span>
    </div>
  );
}
