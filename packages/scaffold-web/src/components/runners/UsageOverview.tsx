import type { UsageSummaryDTO } from "../../api";
import { usageBreakdown } from "../../runs/run-display";
import { usd } from "../../runs/budget-display";

interface Props {
  usage: UsageSummaryDTO;
  onSelect: (name: string) => void;
}

const WINDOW_LABEL: Record<string, string> = { "5h": "Last 5 hours", "7d": "Last 7 days" };
const budget = (n: number | null) => (n === null ? <span className="muted">none</span> : usd(n));

/**
 * Usage across sandboxes (RUN-12, runner.md §7, D85): each runner's spend over the last 5 hours and 7
 * days beside its budgets per run and per task, and the total, since every sandbox uses one Claude
 * account. The total is shown, not enforced.
 */
export function UsageOverview({ usage, onSelect }: Props) {
  return (
    <section className="settings-section usage-overview">
      <h2>Usage across sandboxes</h2>
      <p className="settings-help">All runners share one Claude account, whose limits reset over about 5 hours and a week. The total isn't enforced; each runner parks a task at its own budgets.</p>
      <table className="usage-table">
        <thead>
          <tr>
            <th scope="col">Runner</th>
            {usage.windows.map((w) => (
              <th key={w.key} scope="col" className="num">
                {WINDOW_LABEL[w.key] ?? w.key}
              </th>
            ))}
            <th scope="col" className="num">Budget per run</th>
            <th scope="col" className="num">Budget per task</th>
          </tr>
        </thead>
        <tbody>
          {usage.runners.map((r) => (
            <tr key={r.runner.id}>
              <th scope="row">
                <button className="link" onClick={() => onSelect(r.runner.name)}>
                  {r.runner.name}
                </button>
              </th>
              {usage.windows.map((w) => (
                <td key={w.key} className="num" title={usageBreakdown(r.usage[w.key])}>
                  {usd(r.usage[w.key].cost_usd)}
                </td>
              ))}
              <td className="num">{budget(r.run_budget_usd)}</td>
              <td className="num">{budget(r.task_budget_usd)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">Total</th>
            {usage.windows.map((w) => (
              <td key={w.key} className="num" title={usageBreakdown(usage.total[w.key])}>
                {usd(usage.total[w.key].cost_usd)}
              </td>
            ))}
            <td colSpan={2} />
          </tr>
        </tfoot>
      </table>
    </section>
  );
}
