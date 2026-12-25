# runner-core: notes for agents

The layout of `@scaffold/runner-core`. Claude Code loads this file when you work in this package; the rules for the whole repo are in the root `CLAUDE.md`. The design is [docs/suite/runner.md](../../docs/suite/runner.md) (decisions.md D73 to D80).

`packages/runner-core/src/` (`@scaffold/runner-core`, runners as a module, D74) is laid out like github-core, one folder per entity:
- A new entity (runs, stages, decisions and briefings were added this way) **adds a folder, a table line in `db/schema.ts`, a migration and a line in `container.ts`**, rather than editing shared files.
- It depends only on platform-core at runtime. It reaches Tasker through `space://` links (spaces) and Tasker's services passed in at call time (tasks, process settings), never by importing tasker-core; Tasker doesn't know the module exists.

## Module

- `module.ts`: `runnerModule` (name `runner`, migrations `runner/NNNN_name`, `links`: the `runner://` resolver).
- `needs.ts`: `RunnerNeeds`, all optional: `subjectActivity` (`subject-activity.port.ts`, Tasker's `TaskerSubjectActivity`: run entries in the task's history), passed by the server's composition.
- `container.ts`: `createRunnerServices(root, scope, platform, needs)`, the composition root: `runners`, `runnerSpaces`, `releasedWork`, `runs`, `runStages`, `runDecisions`, `briefings`, `runQuestions`, `usage`, `sandboxes`.
- `db/schema.ts`: `RunnerDB extends PlatformDB`: `runners`, `runner_spaces`, `runs`, `run_stages`, `run_decisions`, `sandbox_definitions`.
- `db/migrations/`:
  - `runner/0001_runners`: `runners` and `runner_spaces`.
  - `runner/0002_runs`: `runs`, `run_stages`, `run_decisions`.
  - `runner/0003_sandboxes`: sandbox definitions and `runners.sandbox_version`.
  - `runner/0004_runner_budgets`: `runners.run_budget_micros` and `task_budget_micros`.
- `shared/db.ts`: `Db` bound to `RunnerDB`.

## `entities/runner/` (runner.md §7)

- `runner.table.ts`: `runners`: id `rnr_`, unique lowercase `name`, `version`, `sandbox`, `sandbox_version`, `run_budget_micros`, `task_budget_micros`, `actor_id` (the actor whose token registered it), `registered_at`, `updated_at`, `last_heartbeat_at`.
  - `sandbox` and `sandbox_version`: the definition and version it reports it was made from; the version only with a sandbox, neither checked against the definitions (D83 (6)).
  - `run_budget_micros`, `task_budget_micros` (D85): the budgets it reports it enforces, micro-dollars, null for none; RunnerDTO's `run_budget_usd`, `task_budget_usd`.
- `runner-budget.ts`: converts and words the budgets.
- `runner-name.ts`: `runnerName`, the name rule.
- `runner-status.ts`: `runnerStatus`, pure: online while the last heartbeat is at most `RUNNER_OFFLINE_AFTER_MS` (90 s) old; runners beat every `RUNNER_HEARTBEAT_INTERVAL_MS`, 30 s.
- `runner.dto.ts`: `RunnerDTO` with `status` and `spaces`.
- `runner.shapes.ts`: `registerRunnerShape`.
- `runner.repository.ts`.
- `runner-ref.ts`: `resolveRunner` (a name, id or `runner://` link); `lockRunner` (locks a runner's row and reads it again, NOT_FOUND when it was removed meanwhile; used by every write that hangs off a runner).
- `runner-view.ts`: `RunnerView`: rows to DTOs, every runner's spaces in one query and described through `space://` in one batch.
- `runner.links.ts`: `RunnerLinkResolver`: `runner://<name>` readable, `runner://rnr_...` stable.
- `runner.service.ts`: `RunnerService`, `svc.services.runners`:
  - `list`, `get`.
  - `register`: new, or again with the same actor, also when a retried first registration lost the insert (version, sandbox and budgets updated, heartbeat moved); another actor's name is CONFLICT.
  - `heartbeat`: only the registering actor, else FORBIDDEN; **writes no activity** (D77 (1)).
  - `remove` (D79): admin-only, frees the name; drops its spaces, each logged as unassigned with the space's id, then `runner_removed` under `runner://rnr_...`; CONFLICT while it has an open run (`RunRepository.openOfRunner`, after locking the runner's row as `register`, `assign`, `unassign` and runs' `open` do); ended runs stay and name it by id.

## `entities/runner-space/` (runner.md §4)

- `runner-space.table.ts`: `runner_spaces`, keyed by runner and space id; a space may have several runners.
- `runner-space.repository.ts`.
- `space-ref.ts`: `resolveSpace` through the link registry.
- `runner-space.service.ts`: `RunnerSpaceService`, `svc.services.runnerSpaces`: `assign`, `unassign`, admin-only (`requireAdmin`), idempotent, logged under the runner's `runner://rnr_...` subject with the space's `space_id`.

## `entities/work/` (D73)

Release is a status, so there is no release data.
- `work-services.port.ts`: `WorkTaskerServices`: Tasker's `queryTasks` and `getProcessSettings`, typed structurally.
- `work.dto.ts`: `RunnerWorkDTO`: per non-archived assigned space, its ready `todo` tasks in Tasker's order and its `runner_merges_prs`.
  - Tasker's status filter also matches status names, so the results are filtered on `status_category`, read in one query.
  - Tasker's `queryTasks` reads at most 5000 rows matching the status before its ready filter, so `total` is exact only up to that many `todo` tasks in a space.
- `work.shapes.ts`: `listWorkShape`: `limit`.
- `released-work.service.ts`: `ReleasedWorkService`, `svc.services.releasedWork.list(svc.services, runner, { limit })`: read-only, for anyone signed in.

## `entities/run/` (runner.md §5 and §7, decisions.md D78)

- `run.table.ts`: `runs`: id `run_`, `task_id` (`tsk_`), `runner_id`, `attempt` (per task, unique with it), `status`, `pr`, `build_session_id`, `opened_by`, timestamps, `ended_at`; indexed on `(runner_id, status)` for a runner's open runs.
- `run-status.ts`: `RUN_STATUSES`, `OPEN_RUN_STATUSES` (`active`, `waiting`), `RUN_ENDINGS`, `isOpenRun`; an ended run never changes.
- `run-usage.ts`: usage columns shared by stages and decisions (four token counts and `cost_micros`), `usageDTO` with `cost_usd`, `sumUsage` (each session once, each field at its highest value over the session's rows, since a resumed session reports its whole spend again), `usageText`.
- `run-usage.shapes.ts`: `usageShape`: the Agent SDK's names, session totals that replace the stored ones.
- `run.dto.ts`: `RunDTO`: task, runner, stages, decisions, total usage.
- `run.shapes.ts`, `run.repository.ts`, `run-ref.ts`.
- `task-ref.ts`: `resolveTask`, `taskRefs` through `task://`.
- `run-view.ts`: `RunView`: rows to DTOs in a few batched queries.
- `run-access.ts`: `requireRunnerActor`, `writableRun`: only the actor that registered the run's runner writes, FORBIDDEN otherwise, checked before it locks the run's row with a no-op UPDATE and reads it again, so writes to one run run one after another on Postgres; `open` locks the runner's row the same way.
- `run-space-check.ts`: a run opens only for a task in one of the runner's spaces, not archived.
- `run-activity.ts`: `RunActivity`: every write logged under the task's `task://tsk_...` with `changes.run`, placed by `subjectActivity`.
- `run.service.ts`: `RunService`, `svc.services.runs`:
  - `get`, `listForTask`, `listOpen`.
  - `open`: CONFLICT when this runner already has an open run for the task.
  - `update`: status, PR, build session; no ending while a stage runs.
  - `end` (D80): admin-only, ends another runner's open run with a required reason, `parked` by default; CONFLICT while the runner is online, and while a stage runs unless `stage_status` ends it too; locks the run's row as `writableRun` does, then the runner's; `merged` and `closed` only with a PR.

## `entities/run-stage/`

Only on open runs.
- `run-stage-kind.ts`: `RUN_STAGES`, `RUN_STAGE_STATUSES`.
- `run-stage.table.ts`: `run_stages`: id `rst_`, `seq` per run, session, model, summary, usage.
- DTO, shapes, repository.
- `run-stage.service.ts`: `RunStageService`, `svc.services.runStages`: `start` (one running stage per run), `update` (progress, usage, end; an ended stage keeps its status).

## `entities/run-decision/`

Only on open runs.
- `decision-points.ts`: `DECISION_POINTS`: each point with the decisions it accepts (runner.md §6), `stuck` included.
- `run-decision.table.ts`: `run_decisions`: id `rdc_`, point, decision, reason, payload JSON, session, model, usage.
- DTO, shapes, repository.
- `run-decision.service.ts`: `RunDecisionService`, `svc.services.runDecisions.record`.

## `entities/briefing/` (runner.md §5, D76 (5))

What a build agent gets up front. The repo's files are the runner's to read, so decisions and docs are passed on by name.
- `briefing-services.port.ts`: `BriefingTaskerServices`: Tasker's `getTask` and `queryTasks`, typed structurally, so get_task's enrichers (GitHub's `pull_requests`, Docs' `attachments`) come along when loaded.
- `task-mentions.ts`: `taskMentions`, pure: decisions with their parts and `D1 to D5` or `D1–D5` ranges, questions, markdown files with `§` sections, other paths, task refs and links in the description; `CLAUDE.md` files left out.
- `task-work.ts`: pure: a task's files from `metadata.files`, its PRs from GitHub's links, its runs' PRs and `metadata.pr`, deduped by `prKey` (host/owner/repo/number).
- `map-limit.ts`: `mapLimit`, at most N calls in flight.
- `briefing-runs.repository.ts`: runs of several tasks, read-only.
- `briefing.dto.ts`: `BriefingDTO`: task, mentions, related tasks with files, PRs and runs, the files they and the task itself touched, the space's other open PRs, `run_status`, `markdown`.
  - Related tasks: dependencies, parent, named tasks, siblings; at most 25.
  - Open PRs: tasks in review, then in progress (an ended run's PR isn't open), with their overlap with files the task or another related task touched.
- `briefing.shapes.ts`: `getBriefingShape`.
- `briefing-text.ts`: `briefingText`, pure: the markdown.
- `briefing.service.ts`: `BriefingService`, `svc.services.briefings.get(svc.services, { task, comments? })`: read-only, for anyone signed in, no activity.
  - Named refs are kept only when they name an existing task, checked in one `task://` link lookup.
  - Related tasks and open-PR candidates are read with `getTask` 8 at a time, since Tasker has no batch read with `metadata` and PR links.

## `entities/merge-mode/` (D75)

- `merge-mode-settings.ts`: `RUNNER_PROCESS_SETTINGS`: `runner_merges_prs`, off by default, passed to Tasker as `TaskerNeeds.processSettings` in `scaffold-server/src/modules.ts` after GitHub's, so it is admin-only and shown and set like the others.

## `entities/sandbox/` (runner.md §2, decisions.md D83)

Sandbox definitions. The scaffold repo's own definition is `sandbox/definition.json`.
- `sandbox.table.ts`: `sandbox_definitions`: id `sbx_`, unique lowercase `name`, `version`, `description`, `space_ids`, `repos`, `image`, `toolchain`, `setup`, `allowlist`, `secrets` (names only), `settings`; lists and settings as JSON text.
- `sandbox-name.ts`: the name rule (the runner-name rule).
- `sandbox-settings.ts`: `SandboxSettings`, `SANDBOX_SETTING_DEFAULTS`: D76's, plus `run_budget_usd`, `task_budget_usd`, null by default.
- `sandbox.shapes.ts`: `createSandboxShape`, `updateSandboxShape`: lists replaced whole, settings merged with null resetting one, `expected_version`.
- `sandbox.dto.ts`: `SandboxDTO`: spaces with their repos, `clone` (`repos`, or the non-archived spaces' repos), `settings` as set and `runner_settings` filled in.
- `sandbox.repository.ts`.
- `sandbox-ref.ts`: `resolveSandbox`: name, id or `sandbox://`.
- `sandbox.links.ts`: `SandboxLinkResolver`.
- `sandbox-services.port.ts`: `SandboxTaskerServices`: Tasker's `getSpace`, typed structurally, whose `github` gives a space's repo.
- `sandbox-view.ts`: rows to DTOs, each space read once.
- `sandbox.service.ts`: `SandboxService`, `svc.services.sandboxes`, each method taking `svc.services` first:
  - `list`, `get`: anyone signed in.
  - `create`, `update`: admin-only; an edit that changes something moves `version` up by one under a row lock and is logged under `sandbox://sbx_...` with what changed.

## `entities/run-question/` (runner.md §4 and §7, for the runner page)

- `run-question.dto.ts`: `RunQuestionDTO`: the run, its task now, its latest `question` comment.
- `run-question-services.port.ts`: `QuestionTaskerServices`: Tasker's `queryTasks` and `getTask`, typed structurally.
- `run-question.service.ts`: `RunQuestionService`, `svc.services.runQuestions.list(svc.services, runner)`: read-only, for anyone signed in.
  - The runner's parked runs that are still their task's latest attempt (`RunRepository.latestParkedOfRunner`), kept while the task is in the `review` category and not archived.
  - One `queryTasks` per space, then the candidates' recent comments four at a time; the question is the latest `question` comment since the run opened.

## `entities/usage/` (runner.md §7, D85)

Usage against budgets, for the Runners screen. Nothing enforces a total (D85 (6)).
- `usage-row.ts`: `UsageRow`: a stage's or decision's usage with its run, runner, task, session and when it last reported.
- `usage-window.ts`: `usageSince`, pure: per runner, each session's growth since a time, given to the runner of its latest row in the window; `addUsage`.
- `usage.repository.ts`: rows since a time plus their sessions' earlier rows, rows of runs, runs of tasks; `in` lists chunked.
- `usage.dto.ts`: `USAGE_WINDOWS` (5h and 7d), `UsageSummaryDTO`, `RunnerUsageDTO`, `OpenRunUsageDTO`.
- `usage.service.ts`: `UsageService`, `svc.services.usage.summary()`: each runner's spend per window and budgets, its open runs' run and task spend (a task's: the sum of its runs' `usage`, as the runner counts it), the total over every run; read-only, for anyone signed in.

## Adapters

- `scaffold-server/src/routes/runner.ts`: the group: `runners.ts`, `runner-spaces.ts`, `runner-work.ts`, `runs.ts`, `briefings.ts`, `runner-questions.ts`, `sandboxes.ts`, `runner-usage.ts` (`GET /api/runner-usage`).
  - `DELETE /api/runners/:runner` removes a runner; `POST /api/runs/:run/end` ends a run as an admin.
- scaffold-cli: `scaffold runner list|show|assign|unassign|remove`, `scaffold run list|end` and `scaffold sandbox list|show|apply` over those routes (`apply` is `PUT /api/sandboxes/:sandbox`, `SandboxService.apply`, D90).
- No MCP tools for runners, spaces, sandbox definitions or writing runs (D74 (2), D83 (5)); `@scaffold/runner-mcp` has the read-only `list_runs`.

## Tests

`test/runners.test.ts`, `test/runs.test.ts`, `test/runner-removal.test.ts`, `test/run-end.test.ts`, `test/run-questions.test.ts`, `test/sandboxes.test.ts`, `test/usage.test.ts` open Tasker and the runner module as the server does, on Postgres (`tasker-core/test/db.ts`).
