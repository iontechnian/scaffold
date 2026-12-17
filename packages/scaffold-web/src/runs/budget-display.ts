/** An amount in USD as the UI shows it: $1.20. */
export const usd = (n: number) => `$${n.toFixed(2)}`;

/** From this share of a budget on, a meter shows as near it. */
export const BUDGET_NEAR = 0.8;

/** How spend stands against a budget (RUN-12, D85): `none` without one; `over` once reached, where the runner parks the task. */
export function budgetLevel(spent: number, budget: number | null): "none" | "ok" | "near" | "over" {
  if (budget === null) return "none";
  if (spent >= budget) return "over";
  return spent >= budget * BUDGET_NEAR ? "near" : "ok";
}

/** "$1.20 of $2.00", or "$1.20, no budget". */
export const budgetLabel = (spent: number, budget: number | null) => (budget === null ? `${usd(spent)}, no budget` : `${usd(spent)} of ${usd(budget)}`);
