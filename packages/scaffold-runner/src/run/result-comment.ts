import type { RunDTO } from "@scaffold/runner-core";

const tokens = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

/**
 * The `result` comment of a hand-off (D75 (2)): the PR, what the run did (stages, the findings acted
 * on), the task's checklist (`checklist.ts`'s `settleChecklist`: done, or the items left open and
 * why) and what it cost, from the run's own record.
 */
export function resultComment(run: RunDTO, ref: string, pr: string, merged: boolean, checklist: string[] = []): string {
  const stages = run.stages.filter((s) => s.status !== "skipped");
  const count = (kind: string) => stages.filter((s) => s.stage === kind).length;
  const reviews = stages.filter((s) => s.stage === "review" && s.summary);
  const u = run.usage;
  const total = u.input_tokens + u.output_tokens + u.cache_read_tokens + u.cache_write_tokens;
  return [
    `**${merged ? "Merged" : "Ready for review"}** by the scaffold runner (run ${run.attempt} of ${ref}): ${pr}`,
    "",
    merged ? "CI is green and the review's findings are resolved; the runner merged it." : "CI is green and the review's findings are resolved. The PR is left for you to merge; the runner keeps it up to date with main while it waits.",
    "",
    `- Stages: ${count("build")} build, ${count("check")} check, ${count("review")} review, ${count("follow-up")} follow-up`,
    ...reviews.map((s) => `- Review: ${s.summary}`),
    ...checklist,
    `- Usage: ${tokens(total)} tokens, $${u.cost_usd.toFixed(2)}`,
  ].join("\n");
}
