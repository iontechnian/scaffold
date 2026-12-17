/** A budget in USD as stored (micro-dollars, an integer like run usage's `cost_micros`), or null for none. */
export const usdToMicros = (usd: number | null | undefined): number | null => (usd === null || usd === undefined ? null : Math.round(usd * 1_000_000));

/** A stored budget back in USD, or null for none. */
export const microsToUsd = (micros: number | null): number | null => (micros === null ? null : micros / 1_000_000);

/** ", budgets $5.00 per run, $20.00 per task" for a registration's summary; empty without budgets. */
export function budgetText(runMicros: number | null, taskMicros: number | null): string {
  const parts = [runMicros !== null ? `${usd(runMicros)} per run` : null, taskMicros !== null ? `${usd(taskMicros)} per task` : null].filter((p) => p !== null);
  return parts.length ? `, budget${parts.length > 1 ? "s" : ""} ${parts.join(", ")}` : "";
}

const usd = (micros: number) => `$${(micros / 1_000_000).toFixed(2)}`;
