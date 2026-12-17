import type { OpenRunUsageDTO, RunDTO, RunnerUsageDTO } from "../../api";
import { BudgetMeter } from "./BudgetMeter";
import { currentStage, prLabel, usageBreakdown, usageLabel } from "../../runs/run-display";
import { timeAgo } from "../../util";
import { RunStatusBadge } from "./RunStatusBadge";

interface Props {
  run: RunDTO;
  onOpenTask: (ref: string) => void;
  /** Its runner's budgets and this run's and its task's spend (RUN-12); left out while the usage loads. */
  budgets?: Pick<RunnerUsageDTO, "run_budget_usd" | "task_budget_usd">;
  spend?: OpenRunUsageDTO;
}

/** One open run on the runner page: its task, attempt, status, current stage, PR and usage so far, and its spend against its runner's budgets (RUN-12). */
export function OpenRunRow({ run, onOpenTask, budgets, spend }: Props) {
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
      {budgets && spend && (budgets.run_budget_usd !== null || budgets.task_budget_usd !== null) && (
        <div className="run-row-budgets">
          <BudgetMeter label="Run" spent={spend.run_usd} budget={budgets.run_budget_usd} />
          <BudgetMeter label="Task" spent={spend.task_usd} budget={budgets.task_budget_usd} />
        </div>
      )}
    </li>
  );
}
