import { budgetLabel, budgetLevel } from "../../runs/budget-display";

interface Props {
  /** What it is a budget for, e.g. "Run" or "Task". */
  label: string;
  /** Spent so far, in USD. */
  spent: number;
  /** The budget in USD, or null when the runner has none. */
  budget: number | null;
}

/** Spend against one of a runner's budgets (RUN-12, D85): a bar that turns amber near it and red once reached (the runner parks the task there). */
export function BudgetMeter({ label, spent, budget }: Props) {
  const level = budgetLevel(spent, budget);
  const text = `${label} ${budgetLabel(spent, budget)}`;
  return (
    <span className={`budget-meter budget-${level}`} title={level === "over" ? `${text}: budget reached; the runner parks the task` : text}>
      <span className="budget-meter-label">{text}</span>
      {budget !== null && (
        <span className="budget-meter-bar" role="meter" aria-label={`${label} budget`} aria-valuemin={0} aria-valuemax={budget} aria-valuenow={Math.min(spent, budget)}>
          <span style={{ width: `${Math.min(100, (spent / budget) * 100)}%` }} />
        </span>
      )}
    </span>
  );
}
