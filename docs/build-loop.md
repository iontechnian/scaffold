# The build loop

How one coordinating Claude Code session works through a set of tasks without the person: it hands each ready task to a `developer` agent, checks the PR, merges it, and moves on. It runs only inside the sandbox ([sandbox.md](sandbox.md)). Start it with `/build-loop` and, optionally, the scope (e.g. `/build-loop PLAT`); the default scope is the PLAT, DOCS and DIAG spaces and TASKER's *Evidence* list.

**The runner replaces this loop** ([sandbox.md](sandbox.md#the-runner), [suite/runner.md](suite/runner.md) §5, RUN-5): a Node program that does the same steps without a coordinator session (claim, build, check and CI, review by a fresh agent, follow-ups, merge or hand-off), starting each agent fresh after a `git pull`, recording every stage in scaffold and resuming after a restart. Its rules are this file's, as code (D76): up to three tasks at once, only when a decision agent says they don't overlap (D84), the retry limit of two, the review efforts below, no force-push. Two things differ: by default it leaves the merge to the person (a space's `runner_merges_prs`, D75) and keeps waiting PRs up to date with `main`; and release is a status, `todo` in a space assigned to it (D73), not the backlog and free text this loop takes. Prefer it; this loop stays for scopes the runner isn't assigned to, and until the runner has done a full run.

The person decided (docs/suite/decisions.md D19) that **in this loop, the coordinator merges its own PRs** once every check below passes. Everywhere else, `CLAUDE.md`'s rule stands: the person merges.

## Rules

- Run only where `SANDBOX=1`. If it isn't set, stop and say so.
- Work on tasks in a **To Do** status, plus Backlog tasks in spaces the person has explicitly released for the loop (they say so when starting it, or in a comment on the space's first task). Never pick up a task in review, done or cancelled, or one assigned to a human.
- Take the next task with `query_tasks` (`ready_only: true`, the scope, `status: ["todo"]` plus released backlog), lowest ref first within a phase, following the order in `docs/suite/plan.md`.
- **Model per task:** a task tagged `model:sonnet` or `model:haiku` gets its developer run (and follow-ups) on that model, through the Agent tool's `model`; any other task runs on the session's model. The `result` comment names the model, so the token report (`sandbox/token-report.mjs`, by model and by task) can compare.
- At most **three** developer agents at once, and only for tasks that don't touch the same files. A task that renames or moves packages (PLAT-8, PLAT-1, PLAT-2) runs alone.
- Never: force-push, push to `main` directly, delete branches other than merged task branches, edit the ruleset or weaken CI to make a check pass (keeping CI in step with a task's own changes, such as a moved Dockerfile path, is fine and goes in the same PR), or change anything outside the repository and the tracker.

## One task, start to finish

1. **Build.** Start a `developer` agent with the task ref and a prompt from the template below ("Developer prompts"). It follows `docs/task-workflow.md`: worktree, build, tests, PR, task to review.
2. **Wait for CI.** Run `gh pr checks <number> --watch` in the background (`run_in_background`), carry on with other tasks, and act on the notification when it ends. Never wait in the foreground: every turn spent waiting re-sends the coordinator's whole context. If CI fails, run the developer agent again on the same task (a follow-up build) with the failure in a task comment.
3. **Review.** A separate review pass that didn't write the code: run `/code-review medium <number>` on the PR (`high` only when the task touches storage, migrations, auth or permissions; a re-review after a follow-up build runs `/code-review low <number>`, since it only checks the fixes and the new commits). `medium` has no recipe of its own: its agent gets high's prompt (4 angles, bugs and CLAUDE.md conventions, up to 10 findings, and the prompt says "high effort") but runs at medium reasoning effort, about two thirds of high's cost. That is the intended level (decisions.md D93). This is the task's one review: developers in this loop don't review their own diff first (D93 (4)). Also check the diff against the task's "Done when" line, the docs it names, and the rules in `CLAUDE.md` (one file per unit, dialect-neutral SQL, activity on mutations, hints on errors, `.describe()` on shapes). UI tasks also need a Playwright screenshot of the changed screen attached to the PR. Post the findings on the PR. If there are real problems, run a follow-up build; the developer replies on each finding.
4. **Retry limit.** At most two follow-up builds per task. After that, stop work on that task (leave it in review with a `question` comment explaining what's stuck) and continue with tasks that don't depend on it.
5. **Merge.** When CI is green and the review has no open findings: `gh pr merge <number> --merge`. Never `--admin`.
6. **Close.** Move the task to done with a `result` comment linking the PR and summarising the review. Delete the merged branch (`git push origin --delete <branch>`, `git branch -d <branch>`), and `git pull` in the sandbox's main checkout.
7. **Conflicts.** If another merge made an open PR conflict, the follow-up build (whose `scripts/task/start.mjs <REF> --follow-up --conflict-ok` sets up the worktree despite the conflict) merges `origin/main` into the task branch (a merge commit, no rebase, no force-push), resolves, re-runs the checks and pushes. This is the loop's exception to the workflow's "stop on conflict" rule.

## Developer prompts

The developer already has `CLAUDE.md` and reads `docs/task-workflow.md` itself, so its prompt carries only what it can't find there. Keep it to this template:

```
<First|Follow-up> build of <REF> (PR #<n> if any), in the sandbox build loop (SANDBOX=1); the coordinator reviews the PR, so skip your own /code-review.
[Follow-up: act on <the review comment URL, or "the CI failure in the latest task comment", or "the merge conflict with main: merge origin/main, no rebase">.]
[Released backlog: <REF> may be claimed although it is in Backlog; pass `task: "<REF>"` to claim_task.]
[Other agents are working on <REFs> in <files or packages>; avoid those files.]
[Coordinator notes: <a decision or leaning the task needs that isn't in its description, or "none">.]
```

Don't restate the workflow, the sandbox's Postgres command, or the docs to read; don't tell the developer to read this file or `docs/sandbox.md`. If a note is needed by every developer, it belongs in `docs/task-workflow.md` instead.

## Keeping the coordinator's context small

The coordinator's context grows with everything it reads, and every turn re-sends it, so it reads summaries, not raw output:

- CI logs, diffs and review details stay with the developer or the review subagent; take their short reports. When a check fails, put the failing check's name and the `gh run view --log-failed` command in the task comment for the follow-up build, not the log itself.
- Read a doc once per run, and only the parts the next decision needs.
- After each batch of merges, post the run's state as a `progress` comment on the first task in scope: merged, open (with PR and stage), parked, next. A fresh session started with `/build-loop` continues from that comment, and starting one is cheaper than carrying a long run in one context, so when the person checks in on a long run, suggest it.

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
