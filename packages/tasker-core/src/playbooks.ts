/**
 * Playbooks are the user-owned *process* half of tasker's MCP prompts: conventions such as how
 * to size tasks or what a review checks. The *mechanics* (which tools to call) live in the MCP
 * server and are not editable. Each playbook resolves: space override, then instance override,
 * then the built-in default below.
 */
export const BUILTIN_PLAYBOOKS = {
  plan: {
    title: "Planning conventions",
    description: "How goals are broken into tasks (used by the plan_goal prompt and shown to planning agents).",
    body: `- Check for existing tasks covering the goal (query_tasks with text) and extend them instead of duplicating.
- Reuse existing lists; only create a list when the work is a clearly separate stream.
- Size tasks so each can be finished in one focused session; split anything larger into subtasks.
- Every task description ends with a "**Done when:**" line stating a verifiable outcome.
- Add dependencies only for real ordering constraints, so independent work stays parallel.
- New committed work goes to To Do; speculative ideas go to Backlog.
- Don't assign people unless asked.`,
  },
  review: {
    title: "Review conventions",
    description: "What a review checks and how its outcome is recorded (used by the review_task prompt and shown on tasks).",
    body: `- Judge the work against the task's "Done when" line, not personal preference.
- Look at the evidence: files/branch/PR in metadata, result comments, tests that were run.
- If it passes: post a "result" comment summarising what you verified and move the task to Done.
- If it doesn't: post a "question" comment listing concrete gaps and move the task back to In Progress (or In Review if a human must decide).
- Don't fix the work yourself during a review; describe what is missing.`,
  },
} as const;

export type PlaybookName = keyof typeof BUILTIN_PLAYBOOKS;
export const PLAYBOOK_NAMES = Object.keys(BUILTIN_PLAYBOOKS) as PlaybookName[];

/** Scope value used for instance-wide overrides (space overrides use the space id). */
export const INSTANCE_SCOPE = "*";
