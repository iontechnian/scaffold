import type { AgentRequest, AgentResult, Agents } from "./agents.js";

/**
 * Agents with a spending cap (RUN-12, decisions.md D85): each query gets what is left of the run's
 * and task's budgets as the Agent SDK's `maxBudgetUsd`, so one long agent can't run far past a
 * budget. That cap counts only the query's own spend, a resumed session's included: the SDK's types
 * (0.3.350, `SDKResultSuccess.total_cost_usd`) say a resumed session's `total_cost_usd` carries on
 * from the session's earlier total, but "maxBudgetUsd counts only the spend since this query() call
 * started", so the cap is what is left, not that plus the session's earlier cost. What a query spent (its session's cost less what the
 * session had spent before) is taken off for the next query of the same step. The pipeline makes a
 * new one per step, from the costs recorded in scaffold, and checks the budgets themselves there.
 */
export class BudgetAgents implements Agents {
  constructor(
    private readonly inner: Agents,
    private remainingUsd: number,
  ) {}

  /** What is left, in USD. */
  get remaining() {
    return this.remainingUsd;
  }

  async run(req: AgentRequest): Promise<AgentResult> {
    // A cap of zero would stop the agent before it starts; the SDK needs a positive amount.
    const cap = Math.max(this.remainingUsd, 0.01);
    const result = await this.inner.run({ ...req, maxBudgetUsd: req.maxBudgetUsd !== undefined ? Math.min(req.maxBudgetUsd, cap) : cap });
    const spent = (result.usage.total_cost_usd ?? 0) - (req.priorUsage?.total_cost_usd ?? 0);
    if (spent > 0) this.remainingUsd -= spent;
    return result;
  }

  abort() {
    this.inner.abort();
  }

  sessionUsage(sessionId: string, since: string) {
    return this.inner.sessionUsage(sessionId, since);
  }
}
