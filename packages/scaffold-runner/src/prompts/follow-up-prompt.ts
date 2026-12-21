import type { Finding } from "../review/findings.js";
import { AGENT_CHECK, CHECKLIST_FOLLOW_UP, RUNNER_OWNS } from "./build-prompt.js";
import type { DisputedFinding } from "../decisions/review-finding.js";

/** Why a follow-up build runs (runner.md §5's follow-up and waiting rows). */
export type FollowUpReason =
  | { kind: "findings"; pr: string; effort: string; findings: Finding[] | null }
  | { kind: "check"; output: string | null }
  | { kind: "ci"; pr: string; summary: string }
  | { kind: "changes-requested"; pr: string; since: string }
  | { kind: "upheld"; findings: DisputedFinding[] }
  | { kind: "interrupted" };

/** The prompt that resumes the build session for a follow-up (the session already has the task). */
export function followUpPrompt(reason: FollowUpReason, wt: string): string {
  const finish = `Then commit, in ${wt}. ${AGENT_CHECK} ${RUNNER_OWNS} ${CHECKLIST_FOLLOW_UP}`;
  switch (reason.kind) {
    case "findings":
      return [
        `The runner's review (${reason.effort}) of ${reason.pr} found what follows; it is also posted on the PR. Fix each in ${wt}.`,
        "If you think a finding is wrong or out of scope, leave that code as it is and list it under disputed with why.",
        reason.findings ? "```json\n" + JSON.stringify(reason.findings, null, 2) + "\n```" : `The findings are in the runner's latest review comment on the PR (gh pr view ${reason.pr} --comments).`,
        finish,
      ].join("\n");
    case "check":
      return [
        `The runner's full check (node scripts/task/check.mjs) failed in ${wt}.`,
        reason.output ? "```\n" + reason.output + "\n```" : "Its output wasn't kept: run the failing package's tests (npm test in its folder) to see the failures.",
        `Fix the cause. Reproduce on SQLite (npm test in the failing package, with no database URL); don't point any test at the sandbox's Postgres (SANDBOX_POSTGRES_URL), which another run's check may be using: a failure only Postgres shows is fixed from its output, and the runner's next check confirms it. ${finish}`,
      ].join("\n");
    case "ci":
      return `CI is red on ${reason.pr} (${reason.summary}). See why with gh pr checks ${reason.pr} and gh run view --log-failed, fix it in ${wt}. ${finish}`;
    case "changes-requested":
      return [
        `The person moved the task back to To Do to ask for changes on ${reason.pr}.`,
        `Read the task's comments since ${reason.since} (get_task) and the PR's comments and inline review comments (gh pr view ${reason.pr} --comments; gh api repos/{owner}/{repo}/pulls/<number>/comments). Act on them in ${wt}, and reply on each inline comment you dealt with ("Fixed in <short sha>:" or "Not changed:" and why) once the runner has pushed; until then, say in your answer what you did.`,
        finish,
      ].join("\n");
    case "upheld":
      return [
        "A decision agent looked at the findings you disputed and upheld these, so fix them now in this PR; they can't be disputed again:",
        ...reason.findings.map((d) => `- **${d.finding.title}**${"detail" in d.finding ? `: ${d.finding.detail}` : ""}`),
        finish,
      ].join("\n");
    case "interrupted":
      return `The runner restarted while you were working. Carry on where you were in ${wt}, and finish. ${finish}`;
  }
}
