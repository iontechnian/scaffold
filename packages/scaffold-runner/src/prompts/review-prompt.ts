export interface ReviewPromptInput {
  ref: string;
  pr: string;
  worktree: string;
  effort: string;
  /** For a re-review: the head the last review saw, so only later commits are checked. */
  since: string | null;
  /** Titles of findings decision agents dismissed or deferred to other tasks (D82 (2)): not raised again. */
  settled?: string[];
}

/** A review agent's prompt: a fresh session that didn't write the code (runner.md §5, build-loop.md step 3). */
export function reviewPrompt(i: ReviewPromptInput): string {
  // Only the branch's own changes since the last review: its commits (on the first-parent line, so
  // main's own history merged in is left out) and how merges of main resolved conflicts
  // (--remerge-diff shows a merge's changes beyond the automatic result), never what main brought.
  const git = `git -C ${i.worktree}`;
  const scope = i.since
    ? [
        `This is a re-review after a follow-up: check only what the branch itself changed after ${i.since}, and whether the earlier findings (the runner's review comments on the PR) are resolved.`,
        `- The branch's own commits since then: ${git} log -p --first-parent --no-merges ${i.since}..HEAD`,
        `- Conflict resolutions in merges of main since then (empty when they merged cleanly): ${git} log -p --first-parent --merges --remerge-diff ${i.since}..HEAD`,
        `Don't review the changes main brought in with those merges; they were reviewed on main. For context, the whole PR is ${git} diff origin/main...HEAD.`,
      ].join("\n")
    : `Run /code-review ${i.effort} on the branch in ${i.worktree} against origin/main (the Skill tool, skill code-review).`;
  return [
    `Review ${i.pr} for ${i.ref}, as the scaffold runner's reviewer (SANDBOX=1). You didn't write this code; its worktree is ${i.worktree}.`,
    scope,
    `Also check the diff against the task's "Done when" line (get_task ${i.ref}), the docs it names, and the design rules in CLAUDE.md.`,
    ...(i.settled?.length ? [`Decision agents already settled these earlier findings (dismissed, or deferred to tasks of their own; see the runner's comments on the PR): ${i.settled.map((t) => `"${t}"`).join(", ")}. Don't raise them again.`] : []),
    "Don't change files, push, or comment on the PR or the task: the runner posts your findings.",
    "Answer with the findings that must be fixed before merging (an empty list when it is ready). Leave out nits, style preferences and problems that are already on main.",
  ].join("\n");
}
