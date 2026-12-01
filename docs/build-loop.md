# The build loop

How one coordinating Claude Code session works through a set of tasks without the person: it hands each ready task to a `developer` agent, checks the PR, merges it, and moves on. It runs only inside the sandbox ([sandbox.md](sandbox.md)). Start it with `/build-loop` and, optionally, the scope (e.g. `/build-loop PLAT`); the default scope is the PLAT, DOCS and DIAG spaces and TASKER's *Evidence* list.

The person decided (docs/suite/decisions.md D19) that **in this loop, the coordinator merges its own PRs** once every check below passes. Everywhere else, `CLAUDE.md`'s rule stands: the person merges.

## Rules

- Run only where `SANDBOX=1`. If it isn't set, stop and say so.
- Work on tasks in a **To Do** status, plus Backlog tasks in spaces the person has explicitly released for the loop (they say so when starting it, or in a comment on the space's first task). Never pick up a task in review, done or cancelled, or one assigned to a human.
- Take the next task with `query_tasks` (`ready_only: true`, the scope, `status: ["todo"]` plus released backlog), lowest ref first within a phase, following the order in `docs/suite/plan.md`.
- At most **three** developer agents at once, and only for tasks that don't touch the same files. A task that renames or moves packages (PLAT-8, PLAT-1, PLAT-2) runs alone.
- Never: force-push, push to `main` directly, delete branches other than merged task branches, edit the ruleset or weaken CI to make a check pass (keeping CI in step with a task's own changes, such as a moved Dockerfile path, is fine and goes in the same PR), or change anything outside the repository and the tracker.

## One task, start to finish

1. **Build.** Start a `developer` agent with the task ref. It follows `docs/task-workflow.md`: worktree, build, tests, PR, task to review.
2. **Wait for CI.** `gh pr checks <number> --watch`. If CI fails, run the developer agent again on the same task (a follow-up build) with the failure in a task comment.
3. **Review.** A separate review pass that didn't write the code: run `/code-review` on the PR, and check the diff against the task's "Done when" line, the docs it names, and the rules in `CLAUDE.md` (one file per unit, dialect-neutral SQL, activity on mutations, hints on errors, `.describe()` on shapes). UI tasks also need a Playwright screenshot of the changed screen attached to the PR. Post the findings on the PR. If there are real problems, run a follow-up build; the developer replies on each finding.
4. **Retry limit.** At most two follow-up builds per task. After that, stop work on that task (leave it in review with a `question` comment explaining what's stuck) and continue with tasks that don't depend on it.
5. **Merge.** When CI is green and the review has no open findings: `gh pr merge <number> --merge`. Never `--admin`.
6. **Close.** Move the task to done with a `result` comment linking the PR and summarising the review. Delete the merged branch (`git push origin --delete <branch>`, `git branch -d <branch>`), and `git pull` in the sandbox's main checkout.
7. **Conflicts.** If another merge made an open PR conflict, the follow-up build merges `origin/main` into the task branch (a merge commit, no rebase, no force-push), resolves, re-runs the checks and pushes. This is the loop's exception to the workflow's "stop on conflict" rule.

## When to stop and wait for the person

Stop starting new work, finish or park what's running at a clean point, and send a notification (and a `question` comment on the relevant task) when:

- a task needs a decision the docs don't make and no recorded leaning covers it;
- a change would contradict a decision in `docs/suite/decisions.md` (proposing a change to a decision is fine, as a comment; acting on it isn't);
- a task turns out much bigger than described, or needs something outside the sandbox (a new credential, a domain not on the allowlist, a change on the person's machine);
- the same task hit the retry limit, or CI fails on `main`;
- there is no ready task left in scope.

Open questions with a recorded leaning in `decisions.md` don't need the person: take the leaning, record the decision in the same PR, and say so in the task's `result` comment.

## Record

Everything the person needs to catch up lives in the tracker and on GitHub: `progress`, `decision` and `result` comments on tasks, review findings on PRs, and the activity log. The final message of a loop run lists the tasks merged, the tasks parked and why, and what's needed from the person.
