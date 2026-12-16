import type { RunDTO, RunStageDTO, RunStatus, UsageDTO } from "../api";

/** What each run status is called in the UI (docs/suite/runner.md §5). */
export const RUN_STATUS_LABEL: Record<RunStatus, string> = {
  active: "Working",
  waiting: "Waiting for review",
  merged: "Merged",
  closed: "Closed unmerged",
  parked: "Parked",
  failed: "Failed",
};

/** A token count as the UI shows it: 950, 12.3k, 1.2M (the unit picked after rounding). */
export function tokenCount(n: number): string {
  if (n >= 999_950) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

/** All of a usage's tokens. */
export const totalTokens = (u: UsageDTO) => u.input_tokens + u.output_tokens + u.cache_read_tokens + u.cache_write_tokens;

/** "12.3k tokens · $0.42", or null when nothing was used. */
export function usageLabel(u: UsageDTO): string | null {
  const n = totalTokens(u);
  if (!n && !u.cost_usd) return null;
  return `${tokenCount(n)} tokens · $${u.cost_usd.toFixed(2)}`;
}

/** The breakdown for a tooltip: "input 10,000 · output 2,000 · cache read 300 · cache write 0". */
export function usageBreakdown(u: UsageDTO): string {
  const f = (n: number) => n.toLocaleString("en-US");
  return `input ${f(u.input_tokens)} · output ${f(u.output_tokens)} · cache read ${f(u.cache_read_tokens)} · cache write ${f(u.cache_write_tokens)}`;
}

/** The stage a run is in or ended on: its running stage, else its last one; null before the first. */
export function currentStage(run: Pick<RunDTO, "stages">): RunStageDTO | null {
  return run.stages.find((s) => s.status === "running") ?? run.stages[run.stages.length - 1] ?? null;
}

/** A GitHub pull request URL as "acme/web#42"; any other URL as it is. */
export function prLabel(url: string): string {
  const m = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/.exec(url);
  return m ? `${m[1]}#${m[2]}` : url;
}

/** A session id cut to its first 8 characters for display (the whole id goes in a title). */
export const shortId = (id: string) => (id.length > 12 ? `${id.slice(0, 8)}…` : id);

/** A runner's open runs split as its page shows them: what it is working on, and the PRs waiting for the person (D75). */
export function splitOpenRuns(runs: readonly RunDTO[]): { working: RunDTO[]; waiting: RunDTO[] } {
  return { working: runs.filter((r) => r.status === "active"), waiting: runs.filter((r) => r.status === "waiting") };
}
