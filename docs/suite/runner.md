# Runners and sandboxes

**Status: in progress** (2026-12). Phase 1 is built (RUN-1 to RUN-8, with RUN-15 to RUN-17, RUN-19 and RUN-21 to RUN-29 added along the way); phase 2 is partly built (RUN-9, RUN-12, RUN-18 and RUN-20 done, RUN-10 has an open PR, RUN-11, RUN-30 and RUN-31 open); phase 3 is open. §9 has the tasks and their status. The current layout is in `packages/runner-core/CLAUDE.md`, `packages/runner-mcp/CLAUDE.md` and `packages/scaffold-runner/CLAUDE.md`; this note keeps the design and its reasons, and §9 is the part updated as tasks land.

Scaffold as the entry point for getting planned work built. A space is assigned a **sandbox**, a container made from a definition (repos, setup, allowlist, required secrets). The **runner** inside it pulls the space's released tasks, builds, reviews and merges them, and calls a short-lived **decision agent** only when judgment is needed. Scaffold stores and shows sandboxes, runners and runs; a **host launcher**, a separate tool, makes the containers. Tasks: the `RUN` space. Decisions: D69 to D77 (Q12 to Q14 were settled by RUN-1 as D72 to D74).

This replaces the LLM build-loop coordinator ([../build-loop.md](../build-loop.md)) and takes over phase 3 of [../pipeline.md](../pipeline.md).

## Why

The GH run (2026-12-09, 17 tasks, measured with `sandbox/token-report.mjs`) showed what a long-lived coordinator costs:

- **Mostly fixed steps.** Its tool calls were git, gh and CI waits (73), agent launches (39), messages to developers (20) and tracker updates (28). It spent 11% of the run at 187k average context to decide things like "CI is green, so merge".
- **Stale context.** It started 6 seconds before its own `git pull`, so its command text, settings, and the root `CLAUDE.md` that 51 of its 55 subagents got were the old ones. The slimmed `CLAUDE.md` (SCAFF-17) never reached the run.
- **No natural end.** One session ran 18 hours to a 300k context. A restart from a state comment was possible but left to the person to suggest.

A program does the fixed steps for free, pulls before every task, and starts every agent new with a small context.

## 1. The pieces

```
  person / planner agent
          |  plan, release, answer questions
          v
  +------------------- scaffold server (host) --------------------+
  |  tasks, spaces   runners + assignment   runs, stages, usage   |
  |  sandbox definitions (phase 2)          web UI: runner pages  |
  +---------------------------------------------------------------+
          ^  HTTP, outbound from the sandbox only (D70)
          |
  +------ sandbox (container, made by the launcher, D69) ---------+
  |  runner (Node) --> prepare/check/ship scripts (RUN-2)          |
  |     |---------> build agent    (claude, fresh per task)        |
  |     |---------> review agent   (claude, fresh, didn't build)   |
  |     '---------> decision agent (claude, one case, JSON reply)  |
  |  repos, worktrees, Postgres for tests, firewall allowlist      |
  +---------------------------------------------------------------+
          ^
  host launcher: `scaffold sandbox up <name>` (RUN-10, D89); holds the secrets
```

## 2. Sandboxes: definition and instance

A **sandbox definition** (RUN-9, D83; written by admins over HTTP and the CLI, not MCP; read by anyone signed in, the runner included) holds:

- the repos to clone: by default those of the spaces assigned to it (a space has one repo, D64);
- setup commands (`npm ci && npm run build`), and the base image or toolchain;
- the firewall allowlist;
- the secrets it needs, **by name only**; values stay with the launcher (§8);
- runner settings: how many tasks at once, the agents' models, review effort, retry limit (unset ones read as D76's defaults), budgets (RUN-12).

Each edit that changes a definition moves its `version` up by one. `GET /api/sandboxes/<name>` reads one, `scaffold-admin sandbox apply --file <json>` (`PUT /api/sandboxes/<name>`, D90) creates one or makes it match the file, and `sandbox/definition.json` is the scaffold repo's own.

A **sandbox instance** is a running container made from a definition. It holds the runner, the clones and worktrees, a Postgres for tests and a Claude login. Today's `sandbox/` folder is described by the first definition, `sandbox/definition.json`; until the launcher (RUN-10) builds from definitions, the folder's files are still what makes the container.

## 3. The host launcher

**Amended by D89 (2026-12-19):** the launcher is the `sandbox` group of the one `scaffold` CLI ([instance.md §4](instance.md#4-one-scaffold-cli-d89-amends-d69-1)), not a separate tool; what it does is unchanged. Read `scaffold-sandbox <cmd>` below as `scaffold sandbox <cmd>`.

A separate tool, installable on whatever host a sandbox should run on (D69): `scaffold-sandbox up | down | status | logs | update <name>`. It fetches the definition from scaffold, builds the container and volumes, injects the secrets it holds, issues the runner's scaffold token, and starts the runner.

The scaffold server never gets Docker access: that would make it root on the host, and it would put agents with permission prompts off one hop from the person's machine. In phase 3 the launcher can also run as a daemon that polls scaffold for requested actions, so a sandbox can be started from the web UI with the connection still going outward from the launcher (RUN-13).

## 4. Spaces, release and hand-off

- **Assignment.** An admin assigns spaces to a runner (RUN-3). A runner works only in its spaces.
- **Release (D73).** A task is released by its status: a ready task in the `todo` category, in one of the runner's spaces. Backlog is not released; moving a task to To Do releases it. There is no separate release action, and today's free text in the `/build-loop` prompt ("GH is released") goes away.
- **Claiming.** The runner claims released ready tasks with the leases scaffold already has (`claim_task`). If a sandbox dies, its leases run out and the tasks are free again, so no other coordination is needed.
- **Hand-off (D75).** Each space's process setting `runner_merges_prs` (off by default) decides the end of a run. Off: the runner reviews and fixes as usual, then hands the open PR to the person with the task in review, keeps the PR mergeable while it waits, and the person merges. On: the runner merges once the gates pass.
- **Requesting changes.** Comment on the PR or the task and move the task back to To Do: the runner sees its open PR and does a follow-up build on it (D73 (3)).
- **Questions.** Anything that needs the person becomes a `question` comment, and the task moves to review. Scaffold is the one place to answer them, from any sandbox.

## 5. The runner

A plain Node program in its own package, `scaffold-runner` (`packages/scaffold-runner`, RUN-5), running in the sandbox; how to run it is in [../sandbox.md](../sandbox.md). It starts agents with the Agent SDK (D72, confirmed by RUN-5's spike), each with `settingSources` including `project` so it loads the repo's `CLAUDE.md` files and settings. Who does what, and how it reads its state back, is D81. Per task it is a state machine:

| Stage | Done by | Moves on when |
| --- | --- | --- |
| prepare | `git pull`, then `scripts/task/start` (RUN-2) | worktree built |
| build | a new build agent with a short prompt (D76 (5)) and the briefing (RUN-8); it commits but doesn't push (D81 (3)), and checks only with `check.mjs --quick` (D91) | the agent answers `done` (`blocked` parks; `already_done`, when the task's Done when is met already, ends the run, below) |
| check | first `origin/main` merged into the branch when it is behind (RUN-27: GitHub runs no CI on a PR that conflicts with its base), by the runner when clean, by the merge-conflict decision agent (§6) when not, never a rebase or force-push; then the full `scripts/task/check`, the round's only local run of the suites, one check at a time in the sandbox (D91), then `scripts/task/ship --keep-worktree` (pushes, and opens the PR the first time), then `gh` waits for CI | green; failing checks or red CI go to follow-up |
| review | a new review agent that didn't write the code, at the effort D76 (3) picks, findings as JSON, posted on the PR | no findings left; otherwise follow-up |
| follow-up | the **same** build session resumed (by its session id) with the findings or failing checks | back to check |
| hand-off | with `runner_merges_prs` on, `gh pr merge` behind the gates, otherwise the task moves to review with a `result` comment and the lease is released; the worktree is removed | merged and task closed (on), or `waiting` (off) |
| waiting | (off only) each poll: if the PR's branch is behind `main` (which a conflict means too; GitHub's `mergeable` alone isn't trusted), the runner merges `main` in (a conflict goes to the build session as a follow-up), then check, and review at `low` if the diff changed beyond the merge (D81 (8)) | merged by the person: task done (by D67's `pr_merged_moves_to_done` or the runner), run closed; closed unmerged: run closed, task stays in review with a comment; task moved back to To Do: a follow-up build |

- **Who checks what (D91):** the build and follow-up agents run `node scripts/task/check.mjs --quick` (build, typecheck, the tests of the packages the branch changes; no smoke test). Since D86 those tests run on the sandbox's Postgres, and every test run there takes turns under an advisory lock (D92), the agents' and the runner's alike; the check stage runs the full check once per round, then CI runs the suites again. Full checks run one at a time (`SerialRepo`), since every one in a sandbox uses its one Postgres.
- **Gates:** CI green, review findings resolved or deferred, evidence present when the space requires it (D46). The same gates hold before a hand-off in either mode.
- **Retry limit (D76 (4)):** at most two follow-up builds for findings or red CI; past it the task is parked in review with a `question` comment, and the runner continues with tasks that don't depend on it. Bringing a waiting PR up to date with `main` doesn't count.
- **Concurrency (D76 (1), D84):** up to three tasks at once (`SCAFFOLD_RUNNER_CONCURRENCY`, default 1), each run in a place of its own with its own agents; a task starts beside one being built only when the `serialize | parallel` decision says `parallel` against each (a `serialize` keeps it waiting until that one is handed off), and a task tagged `runs-alone` runs alone. Waiting runs don't count.
- **Every agent starts after the pull.** Agents always load the current `CLAUDE.md`, settings and docs, which avoids the GH run's stale context.
- **Usage limits (RUN-26).** An agent that meets the account's usage or rate limit (the SDK's synthetic `rate_limit` message, or a result that is only the limit line) hasn't answered anything: its stage is left `skipped` with a `usage limit:` summary and the runner pauses until the limit resets (the SDK's or the line's reset time, else 15 minutes), claiming nothing, driving no run and starting no agent while still renewing the leases of the runs it holds, then resumes the stage (a follow-up with its own prompt again, counted once against the retry limit). Only Claude's own limit wording counts, not another service's rate limit. It never parks for a limit. - **Nothing to build (RUN-29, D96).** A build agent that finds the task's Done when already met (its subtasks merged, another PR) answers `already_done`, saying how it checked. The build stage succeeds with an `already done:` summary; the runner asks no decision agent and runs no check, review or hand-off: it posts one short `result` comment ("**Nothing to build for WEB-1**: <how it checked>. Move it to Done if you agree, or back to To Do to have the runner try again."), moves the task to review, releases it and ends the run `closed`. It isn't a failure or a park, and the person still closes the task. It is offered only on a first attempt and accepted only when nothing is unmerged (no PR, no changes off `origin/main`); otherwise the answer counts as `done`. A review move the evidence gate refuses parks the run with a question.
- **Park comments say each thing once (RUN-29).** The heading names the stage and a short reason (`build failed: the build agent answered blocked`, then a decision agent's reason); the failed stage's full detail (the agent's whole answer, the check's output) goes under it once, and the heading carries the stage summary only when there is no detail. The runner's internal tags (`briefing: yes`, `resumed`) stay in stage summaries and the run's reason, never in a comment. Decision agents give their reason in about three sentences: their decision and what the person should do, without restating the case.

A park that has nothing for the person to answer (an agent error, a budget, a stage that couldn't run) is a `progress` comment saying what to fix; only a call for the person (a decision agent's park, a build or follow-up agent that stopped as blocked) is a `question`.
- **Restarts.** The runner keeps nothing it can't rebuild: its open runs are in scaffold (§7), so after a restart it reads them back and carries on.
- **Briefing (RUN-8).** Before starting a build agent the runner fetches `GET /api/briefings/<ref>` and appends its `markdown` to the short prompt: the task and its latest comments, the decisions, docs, paths and tasks its description names, the files its dependencies, parent, siblings and named tasks touched (their `metadata.files`, PRs and runs) and the space's open PRs, those touching the same files first and waiting ones marked. Scaffold only has what the tracker records, so decisions and docs are named, not quoted; the agent reads them from the repo.
- **Before decision agents exist.** Each judgment call (§6) parks the task with a `question` comment until RUN-6 lands.

## 6. Decision agents

Where the coordinator really used judgment, the runner starts one short-lived agent (RUN-6). It gets only the case and must reply in a fixed JSON schema, which the runner validates before acting:

| Decision point | Gets | Replies one of |
| --- | --- | --- |
| merge conflict a rebase can't resolve | task, both diffs, the conflict | `resolve` (it fixes it in the worktree), `park` |
| a review finding marked disputed or out of scope | task, finding, diff | `follow_up`, `defer` (new task), `dismiss` |
| a task much bigger than described (the build agent answered blocked) | task, run history | `split` (tasks to create), `park` |
| stuck: the retry limit reached with checks or findings still failing | task, what failed in each try (check summaries, the last check's output, the last findings), run history | `park` (with a question), `split` (only when the task really is too big), `hand_back` (one more attempt) |
| two ready tasks likely to touch the same files | both tasks, files each touched before | `serialize`, `parallel` |

Every reply has the shape `{ decision, reason, payload }`, where `payload` holds what the decision needs (the tasks to create for `split`, the new task for `defer`). An invalid reply is treated as `park`, so `park` can be recorded at every point (D78 (5)). Each decision is recorded on the run, with its tokens.

How the runner asks and acts (RUN-6, D82): each agent runs on Sonnet with a turn limit and without the tracker, read-only except for a conflict's `resolve`. A conflict when catching up a waiting PR goes to the decision agent instead of the build session; disputed findings are settled one by one (`defer` creates the task, `follow_up` goes back to the build session once); a blocked build asks the oversized-task point and the retry limit the stuck point (RUN-24) before parking, and `split` creates the parts as subtasks of the task, which waits for them in To Do; the stuck point's `hand_back` sends the task back to To Do for one more attempt when the failures aren't its own (timeouts under load, a flaky test), once per task. Before the runner starts a task beside tasks being built, it asks the overlapping-tasks point against each (RUN-19, D84). Every decision is recorded before the runner acts on it.

## 7. Runs in the tracker, and what scaffold shows

- **Runner** (RUN-3): name, version, the definition it was made from and that definition's version (RUN-9, D83 (6)), last heartbeat (shown as online or offline), its spaces. An admin removes one (RUN-15, D79), freeing its name; not while it has open runs (an admin can end a lost runner's runs first, D80).
- **Run** (RUN-4): one per task attempt. It records its stages, attempt number, status, agent session ids, tokens and cost per stage, the PR, and the decisions taken. It links to `task://`; only its runner writes it, except that an admin may end the open run of a runner that has gone offline, e.g. after its token was lost (RUN-16, D80), and every change shows in the task's history (D78). A task's runs are readable over HTTP and MCP (`list_runs`). Runners and runs are their own module, `runner` (`runner-core`, `runner-mcp`; D74), so Tasker doesn't know about them.
- **Web UI** (RUN-7): a runner page (status, spaces, current work, open questions) and a task's runs in the task drawer.
- **Budgets** (RUN-12, D85): a budget per run and per task in USD, in the runner's settings (its variables or its sandbox definition's `run_budget_usd`, `task_budget_usd`). The runner checks them before each step that may start an agent, caps each agent at what is left (`maxBudgetUsd`) and parks the task with the numbers once one is reached; it reports them when it registers. The Runners screen shows usage across sandboxes over the last 5 hours and 7 days per runner and in total, beside their budgets, and each open run's and task's spend against them (`GET /api/runner-usage`). All sandboxes share one Claude account's limits; the total is shown, not enforced.

## 8. Credentials and trust

- **Scaffold token.** One agent token per runner. Single user for now (D69), so it is an ordinary agent token. Limiting a token to its runner's spaces waits for RUN-11.
- **Claude login (D72).** A `claude setup-token` token in `CLAUDE_CODE_OAUTH_TOKEN`, on the person's own subscription; `ANTHROPIC_API_KEY` stays unset. In phase 1 it is in the sandbox's environment, and the runner reads it from a file the sandbox writes (`CLAUDE_CODE_OAUTH_TOKEN_FILE`, D81 (2)), since Claude Code strips the variable from its shells.
- **Secrets.** From RUN-10, the GitHub token, the Claude login and any other secrets stay on the launcher's host and are injected when the container starts. Scaffold only records which ones a definition needs.
- **Direction.** Every connection goes outward from the sandbox or the launcher to scaffold (D70). Scaffold never connects into a sandbox and never starts an agent.
- **Containment.** Agents with permission prompts off stay inside the container behind its allowlist, as today (D20).

## 9. Phases and tasks

Status as of 2026-12-25; the `RUN` space has each task's own.

| Phase | Tasks | Result | Status |
| --- | --- | --- | --- |
| 1. One runner | RUN-1 design, RUN-2 task scripts, RUN-3 runners and assignment, RUN-4 runs, RUN-5 the runner, RUN-6 decision agents, RUN-7 web UI, RUN-8 briefings; added along the way: RUN-15 removing a runner, RUN-16 ending a lost runner's runs, RUN-17 the end-to-end run, RUN-19 concurrency, RUN-21 to RUN-29 runner fixes | today's sandbox runs without a coordinator session, visible in scaffold | done |
| 2. Sandboxes from scaffold | RUN-9 definitions, RUN-10 host launcher (`scaffold sandbox up ...`, instance.md §6 step 9), RUN-11 several sandboxes and scoped tokens, RUN-12 budgets; added: RUN-18 settings from the definition, RUN-20 `sandbox apply`, RUN-30 removing the by-hand sandbox files, RUN-31 the launcher for repos without scaffold-runner | any project's sandbox made from scaffold with one command | in progress: RUN-9, RUN-12, RUN-18 and RUN-20 done; RUN-10 has an open PR; RUN-11, RUN-30 and RUN-31 open |
| 3. Scaffold as the entry point | RUN-13 launcher daemon, RUN-14 plan, release and route; added: RUN-32 runner-assigned spaces on the board, RUN-33 recent runs and a budget nudge on the Runners page | plan and release in scaffold; sandboxes do the rest | open |

## 10. Settled by RUN-1

Nothing is left to settle for phase 1. RUN-1 decided:

- **Q12 → D72:** agents are started with the Agent SDK, logged in with a `setup-token` token. RUN-5 starts with a spike confirming that token works for a build agent; if it doesn't, the fallback is `claude -p` on the same token.
- **Q13 → D73:** release by status (`todo`, in an assigned space).
- **Q14 → D74:** a `runner` module.
- **D75:** merge mode, a per-space process setting `runner_merges_prs`, off by default; waiting PRs are kept mergeable.
- **D76:** the runner's settings and defaults (concurrency, models, review effort, retry limit, the build prompt), in the runner's config until RUN-9 (which stores them in the sandbox definition, D83; the runner reading them from there is a follow-up).

Later, not phase 1: acting on review comments the person leaves on a waiting PR without moving the task back to To Do.
