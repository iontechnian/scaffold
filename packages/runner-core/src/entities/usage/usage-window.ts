import { NO_USAGE, type UsageColumns } from "../run/run-usage.js";
import type { UsageRow } from "./usage-row.js";

const KEYS = Object.keys(NO_USAGE) as (keyof UsageColumns)[];

const highest = (rows: readonly UsageColumns[]): UsageColumns => {
  const out = { ...NO_USAGE };
  for (const r of rows) for (const k of KEYS) out[k] = Math.max(out[k], r[k]);
  return out;
};

/**
 * What was spent since `since`, per runner (pure). Rows report their session's totals, so a session's
 * spend in the window is its highest totals minus its highest totals reported before the window
 * (zero when none), each field on its own; a row without a session is its own. A session's spend
 * goes to the runner of its latest row in the window. Spend is placed by when a row last reported,
 * so a stage that ran across the window's start counts in full: close enough for a view of
 * the account's rolling usage limits, which nothing enforces (decisions.md D85 (5)).
 */
export function usageSince(rows: readonly UsageRow[], since: string): Map<string, UsageColumns> {
  const groups = new Map<string, UsageRow[]>();
  for (const r of rows) {
    const key = r.session_id === null ? `row:${r.id}` : `session:${r.session_id}`;
    const g = groups.get(key);
    if (g) g.push(r);
    else groups.set(key, [r]);
  }
  const byRunner = new Map<string, UsageColumns>();
  for (const g of groups.values()) {
    const inside = g.filter((r) => r.at >= since);
    if (!inside.length) continue;
    const after = highest(g);
    const before = highest(g.filter((r) => r.at < since));
    const latest = inside.reduce((a, b) => (b.at > a.at ? b : a));
    const sum = byRunner.get(latest.runner_id) ?? { ...NO_USAGE };
    for (const k of KEYS) sum[k] += Math.max(0, after[k] - before[k]);
    byRunner.set(latest.runner_id, sum);
  }
  return byRunner;
}

/** Several runners' usage added up. */
export function addUsage(parts: Iterable<UsageColumns>): UsageColumns {
  const out = { ...NO_USAGE };
  for (const p of parts) for (const k of KEYS) out[k] += p[k];
  return out;
}
