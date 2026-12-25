# scaffold-runner: notes for agents

The layout of `@scaffold/scaffold-runner`, the runner program. Claude Code loads this file when you work in this package; the rules for the whole repo are in the root `CLAUDE.md`. The design is [docs/suite/runner.md](../../docs/suite/runner.md) §5 and §6 and decisions.md D72, D75, D76, D81, D82, D84, D91 and D96; running it is in [docs/sandbox.md](../../docs/sandbox.md) ("The runner").

A plain Node program, not a scaffold module:
- It runs in the sandbox, talks to scaffold over HTTP with its own token (D70), and drives git, `gh`, the task scripts (`scripts/task/`) and Agent SDK agents.
- It isn't in the server image (the Dockerfile drops it and the SDK after the prune).
- Runtime dependencies: platform-core (`readEnv`), runner-core (DTO types, the heartbeat interval, the decision points) and zod (decision replies), never tasker-core; Tasker's task detail is typed structurally in `scaffold/task-view.ts`.

## `src/` (one unit per file, grouped by what it talks to)

- `main.ts`: the program (bin `scaffold-runner`): reads the settings and the Claude token, wires the real collaborators (the repo behind `SerialRepo`), stops on SIGINT/SIGTERM after the current step (a second signal exits at once).
- `exec.ts`: runs every command in its own process group, which a timeout stops whole; `commandEnv` drops the Claude token for every command.
- `index.ts`: exports the units for tests and later runner work.
- `runner.ts` (`Runner`):
  - Registers (taking its sandbox definition's settings first) and heartbeats every 30 s.
  - Renews the leases of the tasks being worked on every 10 minutes (`renewLeases`), stopping only that run's agent when a person moved its task.
  - Per poll: ends runs whose task is gone, resumes active runs, polls every waiting run (their work waits for a free place and runs in it), then claims released tasks and opens runs (handing a task back if that fails); a run whose drive failed waits a poll interval before the next try.
  - Up to `concurrency` runs at once (D84), each driven in the background in a slot with its own `RunPipeline` and `ScopedAgents`; a task starts beside one being built only through `run/overlap-gate.ts`.
  - `poll` starts drives and returns; `tick` (tests) polls and waits until nothing is driven; `idle` waits for the drives; the loop rests between polls and is woken when a drive ends well.
  - `guard` answers false after an error (so the loop sleeps), parks a run after `MAX_RUN_ERRORS` errors in a row outside its stages, and ends it `failed` when parking fails too; transient scaffold errors propagate to the next poll, and a failed waiting poll is only logged.

### `config/`
- `runner-config.ts`: `readRunnerConfig`, the `SCAFFOLD_RUNNER_*` settings through `readEnv`, falling back to the sandbox's `SANDBOX_TASKER_MCP_URL`/`SANDBOX_TASKER_TOKEN`; `setByEnv`, the sandbox-definition settings a variable set.
- `sandbox-settings.ts`: `applySandboxSettings`, a stored sandbox definition's `runner_settings` (budgets included) into the config in place, except what a variable set; concurrency clamped to 3 with a warning.
  - `Runner.register` reads the definition named by `SCAFFOLD_RUNNER_SANDBOX` each time and sends its `version` as `sandbox_version`.
  - It registers without one when the definition can't be read (not stored, a name outside the rule, a server without the route); only a transient error fails the registration.
- `claude-token.ts`: `readClaudeToken`: `CLAUDE_CODE_OAUTH_TOKEN_FILE`, default `~/.config/scaffold-runner/oauth-token`, then `CLAUDE_CODE_OAUTH_TOKEN` (Claude's own names, read directly). The token goes only to agents.

### `scaffold/`
- `transient.ts`: `isTransient`, `rethrowTransient`, `isUnreachable` (`fetch`'s `TypeError`).
- `reachability.ts`: `Reachability`, owned by `Runner` and shared by the registration, `beat` and `pollLogged`, so an outage logs one `scaffold unreachable at <url> (<cause>)` line and one `scaffold reachable again after <duration>` line; other errors are logged each time.
- `scaffold-api.ts`: `ScaffoldApi` and `HttpScaffoldApi`, with an injectable `fetch`: runners, sandbox definitions, runs, stages, decisions, tasks (read, create, find by title), claims (`routes/claims.ts`), checklist ticks, comments, briefings, process settings, evidence; `ScaffoldApiError` carries the server's code and hint.
- `task-view.ts`: the structural task types.

### `github/`
- `github.ts`: the `GitHub` port: find a branch's PR, its state, wait for CI, merge (never `--admin`), comment.
- `gh-cli.ts`: `GhCli`, through `gh` in the main checkout; CI is read from the pushed commit's check runs, a failed poll retried up to `MAX_FAILED_CHECK_POLLS` in a row; `checksOutcome` is pure.

### `repo/`
- `repo.ts`: the `Repo` port.
- `serial-repo.ts`: `SerialRepo`: the commands that write the main checkout or the shared refs run one at a time, since several runs share them, and the full checks one at a time in a queue of their own, since they share the sandbox's Postgres (D91); `start` runs `--no-build` in turn, then `install` beside the others (D84 (7)).
- `scripts-repo.ts`: `ScriptsRepo`, every command with a timeout (`TIMEOUTS`):
  - `git pull` on main, `start` (with `--no-build` on request) and `install`, `check`, `ship --keep-worktree`, worktree removal without force.
  - The worktree's uncommitted changes, merging `origin/main` in, `divergedFromOrigin` (origin's commits HEAD lacks), a merge's state and a conflict's case, the branch's diff, branch deletion.

### `agents/`
- `agents.ts`: the `Agents` port: one query, new or resumed, with a JSON schema and an `onSession` callback. `Agents.sessionUsage` reads a session's transcript back (D85).
- `sdk-agents.ts`: `SdkAgents`: the Agent SDK with `settingSources: ["project"]`, permission prompts off, the scaffold MCP server over HTTP with `strictMcpConfig` unless `tracker: false`, `maxTurns` and `readOnly` for decision agents, cwd the main checkout; each request's `signal` stops that agent, `abort()` every one (D81 (4)). An aborted query still reports what it spent (no `result` comes).
- `scoped-agents.ts`: `ScopedAgents`: one run's agents, which its `abort()` stops alone (D84 (6)).
- `budget-agents.ts`: `BudgetAgents`: each query capped at what is left of the budgets as `maxBudgetUsd`, its spend taken off for the next (D85).
- `session-usage.ts`: `sessionTotals`, `priorSessionUsage` (a resumed query reports only its own tokens, D81 (1)); `queryTotals`, `interruptedUsage` (an agent cut short).
- `usage-tally.ts`: `UsageTally`: the spend per API message, from the stream events' final counts (`includePartialMessages`) or the transcript, once per message id, its cost estimated.
- `transcript-usage.ts`: `transcriptUsage`, `addTranscript`: a session's and its subagents' transcript files since a time; a cut-short query adds them to its streamed tally, since subagents stream no usage events.
- `token-prices.ts`: list prices per model for that estimate; keep current.
- `usage-limit.ts`:
  - `UsageLimit`, which `SdkAgents` returns as `AgentResult.limit` for the SDK's synthetic `rate_limit` message or a result that is only the limit line, with the reset time from a rejected `rate_limit_event`, a retry's `usage_limit` or the line (`resetFromText`).
  - `UsagePause`, owned by `Runner`, and `PausingAgents`, which every agent the runner starts goes through: a limit starts the pause, and while it holds no agent starts.

### `prompts/`
- `build-prompt.ts`: D76 (5)'s short prompt plus the briefing, `BUILD_REPLY_SCHEMA`, `buildReply`, and the prompt's parts:
  - `RUNNER_OWNS`, with `MERGE_NOT_REBASE`: bring main in with a merge commit, never rewrite pushed commits, since `ship` never forces (the merge-conflict decision's guide says it too).
  - `AGENT_CHECK`: the agent runs `check.mjs --quick`, the check stage the full check (D91).
  - `CHECKLIST_NOTE`/`CHECKLIST_FOLLOW_UP`: tick the task's checklist with `edit_checklist` and report `checklist_done`/`checklist_left`.
  - `ALREADY_DONE_NOTE`: the `already_done` answer, a task whose Done when is met already (D96).
- `follow-up-prompt.ts`: findings, failing checks, red CI, requested changes, findings a decision agent upheld, a restart.
- `review-prompt.ts`.
- `named-docs.ts`: the decisions and docs a description names.

### `decisions/` (runner.md §6's decision agents, D82)
- `decide.ts`: `decide`: asks one agent on the decision model with a point's case and checks the reply with zod (anything else is `park`).
  - Records the reply on the run before the caller acts; records a decision agent the runner stopped as `stopped` with its usage (never reused).
  - Reuses a decision recorded for the same case after a restart (`reused`); `retryInvalid` asks again after an agent error or invalid reply.
  - `DECISION_PROMPT_START`, `clip`, `REASON_RULE` (a reason in about three sentences, the decision and what the person should do, without restating the case).
- `reply-schema.ts`: the flat JSON schema.
- One file per point, each with its case (prompt), JSON schema and zod reply:
  - `merge-conflict.ts`.
  - `review-finding.ts`.
  - `oversized-task.ts`: a blocked build; `SPLIT_PAYLOAD_SCHEMA`.
  - `stuck.ts`: the retry limit; `failedRounds`, what failed in each try.
  - `overlapping-tasks.ts`: with `decideOverlap`, a decision reused for the same next task on the same run since `reuseSince`.

### `review/`
- `findings.ts`: `REVIEW_REPLY_SCHEMA`, `reviewFindings`, `findingsComment` (the PR comment).
- `review-effort.ts`: D76 (3).

### `run/` (the pipeline)
- `next-step.ts`: `nextStep`, pure: the next step from the run's stages, the retry count per hand-off round, whether a review is needed.
- `stage-summaries.ts`: the summary prefixes `nextStep` reads back, `countsAsRetry`, `fit`, `withoutTags` (the internal tags `briefing: yes|no; ` and `resumed; ` out of comments).
- `run-context.ts`: `RunnerDeps`, `RunContext`, `StageRecord`.
- `run-notes.ts`: findings, check output and failure detail per run in the state dir, the detail cleared when the next stage starts; `MemoryRunNotes` for tests.
- One file per stage:
  - `prepare-stage.ts`.
  - `build-stage.ts`.
  - `check-stage.ts`: main merged in first when the branch is behind it, a conflict to `conflict-stage.ts`.
    - Uncommitted changes go to the checks follow-up before the merge is tried; a failed fetch (`FetchError`) is thrown to `guard` to retry a poll later.
    - A branch diverged from its origin copy (rewritten after a push) goes to the checks follow-up to merge it back in before the full check (`divergedNote`).
    - Then check, ship, CI; CI that reports nothing on a PR GitHub calls `CONFLICTING` is parked saying so.
  - `review-stage.ts`.
  - `follow-up-stage.ts`: disputed findings go to `disputed-findings.ts`'s `settleDisputed`.
  - `conflict-stage.ts`: a catch-up conflict, from a waiting PR or the check stage, to a decision agent.
  - `hand-off-stage.ts` with `finishHandOff`.
- `interrupted-stage.ts`: `closeInterrupted`: a stage a killed runner left running, skipped with its transcript's spend.
- `park.ts`: `parkText`, each piece once:
  - The heading is `short` (the stage and a short reason, from `nextStep`) over the failed stage's full detail, or the reason alone when there is no detail, without internal tags.
  - A `question` comment only with `question`, a call for the person: `nextStep`'s `asksPerson` (a decision agent's park, or a build or follow-up agent's `blocked:`), the oversized and stuck points; otherwise a `progress` comment saying what to fix.
- `already-done.ts`: `alreadyDone`: the build answered `already_done` (D96).
  - Accepted by `build-stage.ts` only with no PR and nothing off `origin/main` (else taken as `done`).
  - The task to review and released (a refused move parks with a question), one short `result` comment, the run `closed`, the worktree removed without force.
  - `nextStep`'s `already-done` step, from the build stage's `already done:` summary.
- `oversized.ts`: `oversizedOrPark`: a blocked build asks before parking; `splitTask` makes subtasks, `releaseToTodo`.
- `stuck.ts`: `stuckOrPark`: the retry limit asks the stuck point; `hand_back` releases the task to To Do, offered once per task (after an earlier run's hand-back the schema leaves it out); the case shows the local check output only when the last failure is that check.
- `task-signal.ts`: `taskMoved`, `renewLease`, `stopForTask`: a person closing the task or moving it back stops the run, and the lease isn't renewed over the move.
- `result-comment.ts`.
- `checklist.ts`:
  - `noteChecklist` keeps the agents' checklist reports in the run's notes, resolved to item ids; an item a later reply names as left is no longer counted done.
  - `settleChecklist`, at hand-off, ticks the items reported done and still open and gives the result comment's checklist line, naming each open item with the agent's reason.
- `overlap-gate.ts`: `OverlapGate`, one per poll: the overlapping-tasks decision against each run being built, `isBuilding` (active, not handed off), `overlapFiles` (the briefing's own files and named paths, the worktree's changes), the `runs-alone` tag (D84).
- `budget.ts` (D85): `readBudget` (the run's and task's spend from scaffold, `taskRuns`), `remainingUsd`, `budgetReached` (the park reason with the numbers), `budgetFor` (both, plus deps whose agents are capped, for whatever starts agents on a run), `budgetLine`.
- `pipeline.ts`: `RunPipeline.drive`: one active run until waiting or ended.
  - Before every step but closing an interrupted stage and the hand-off it checks the budgets and parks once one is reached (a park already due keeps its reason, with the numbers after it, and asks no oversized or stuck decision).
  - It gives the step's agents a `BudgetAgents` cap; a waiting run's work and the overlap gate's decisions check the budgets the same way.
- `waiting-run.ts`: `WaitingRun.poll`: merged, closed, the task closed (ended at once), moved back to To Do, the branch behind main.
  - GitHub's `mergeable` alone isn't acted on: the work to do is done by `WaitingRun.work` in a place of the runner's; the worktree and merge are made before the run turns active.

## Failures, stops and limits

- A stage that fails for an unexpected reason ends `failed` with an `error:` summary, which parks the run.
- Only transient scaffold errors (`scaffold/transient.ts`: unreachable, 5xx, 429) escape a stage, and the next poll retries.
- An agent the runner aborted (a stop) ends its stage `skipped`, which resumes it; so does an agent a usage limit stopped (`limitSummary`).
- After a usage limit the runner claims and drives nothing until the limit resets (`Runner.pause`; the pipeline's `stop` answers true while it holds, and the claims check it again as they go), while `renewLeases` keeps the leases of the runs it holds (`held`).
- A follow-up a limit stopped keeps its prefix (`findings: usage limit: ...`), so `nextStep` sends it again with its own reason (`limitedFollowUp`) and it counts once against the retry limit.
- `nextStep` names a failed stage once in a park reason, so a stage's summary doesn't start with `<stage> failed`.
- A new kind of follow-up gets a summary prefix in `stage-summaries.ts` and a case in `nextStep`.

## Tests

- `test/runner.test.ts`: the runner end to end against the real routes (scaffold-server's built `dist`, on the shared test database) with fake GitHub, repo and agents (`test/harness.ts`); also an `already_done` build, and one full check per round (`FakeRepo.checked`).
- `test/next-step.test.ts` and `test/units.test.ts`: the pure parts (and `exec` and `GhCli`'s CI wait).
- `test/decisions.test.ts`: each decision point's schema and canned replies, then the runner acting on them end to end (a blocked build's park comment showing the answer once).
- `test/concurrency.test.ts`: several runs at once (build agents held until let go), the overlap decision, `runs-alone`, an abort per run, `ScopedAgents` and `SerialRepo` (its checks one at a time).
- `test/sdk-agents.test.ts`: `SdkAgents` with the SDK mocked.
- `test/sandbox-settings.test.ts`: the settings a stored sandbox definition gives and the version reported.
- `test/budgets.test.ts`: budgets end to end (parking on the run's and the task's, the caps, the registration) and their units.
- `test/interrupted-usage.test.ts`: the spend of an agent cut short (stopped, or the runner killed) on its stage, in the run's total and the budgets.
- `test/usage-limit.test.ts`: a usage limit end to end (the stage skipped, the runner paused until the reset with a clock, then the stage resumed; a decision agent's limit) and its units.
- `test/checklist.test.ts`: the task's checklist through a run (ticked, the open items named in the result comment, the prompts' lines).
- `test/check-catch-up.test.ts`: the check stage with a branch behind main (a clean merge, a conflict resolved or parked, uncommitted changes, a failed fetch, CI silent on a conflicting PR).
- `test/diverged-branch.test.ts`: the merge-not-rebase rule in every prompt, a diverged branch sent to a follow-up, and `ScriptsRepo.divergedFromOrigin` on real git.
- `test/reachability.test.ts`: an outage logged once across heartbeats and polls (the harness's `net.down`) and other errors each time.
- The harness runs at concurrency 1 unless a test sets `h.deps.config.concurrency`, and with `pollSeconds` 0, so a failed run is retried at the next tick.
- Rebuild scaffold-server before running them after changing its routes.
