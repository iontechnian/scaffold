export interface ReviewPromptInput {
  ref: string;
  pr: string;
  worktree: string;
  effort: string;
  /** For a re-review: the head the last review saw, so only later commits are checked. */
  since: string | null;
}

/** A review agent's prompt: a fresh session that didn't write the code (runner.md §5, build-loop.md step 3). */
export function reviewPrompt(i: ReviewPromptInput): string {
  const scope = i.since
    ? `This is a re-review after a follow-up: check only the fixes and the commits after ${i.since} (git -C ${i.worktree} diff ${i.since}..HEAD), and whether the earlier findings (the runner's review comments on the PR) are resolved.`
    : `Run /code-review ${i.effort} on the branch in ${i.worktree} against origin/main (the Skill tool, skill code-review).`;
  return [
    `Review ${i.pr} for ${i.ref}, as the scaffold runner's reviewer (SANDBOX=1). You didn't write this code; its worktree is ${i.worktree}.`,
    scope,
    `Also check the diff against the task's "Done when" line (get_task ${i.ref}), the docs it names, and the design rules in CLAUDE.md.`,
    "Don't change files, push, or comment on the PR or the task: the runner posts your findings.",
    "Answer with the findings that must be fixed before merging (an empty list when it is ready). Leave out nits, style preferences and problems that are already on main.",
  ].join("\n");
}
