# github-core: notes for agents

The layout of `@scaffold/github-core`. Claude Code loads this file when you work in this package; the rules for the whole repo are in the root `CLAUDE.md`.

The design is [docs/suite/github.md](../../docs/suite/github.md) (decisions.md D62 to D68); its §1 lists the module's folders (`entities/connection/`, `space-repo/`, `pull-request/`, `sync/`, `automation/`).

`packages/github-core/src/` (`@scaffold/github-core`, GitHub as a module, D62) is laid out like docs-core. It depends only on platform-core at runtime and reaches Tasker through the link registry (`platform.links`), its needs and, for status moves, Tasker's services at call time (D67), never by importing tasker-core.

## Module

- `module.ts`: `githubModule` (name `github`, migrations `github/NNNN_name`, `links`: the `github-pr://` resolver), built by `createGitHubModule({ api })`.
  - `api` is the `GitHubApiFactory` the module builds its client with: by default `FetchGitHubApi` against api.github.com; tests pass `FakeGitHub`'s `factory`.
  - The factory is a module option, not a need: needs come from other modules (D5).
- `needs.ts`: `GitHubNeeds` (all optional): `subjectActivity`, the `SubjectActivityPort` declared in `subject-activity.port.ts` (the same shape as Docs' port), which Tasker's `TaskerSubjectActivity` implements; `scaffold-server/src/modules.ts` wires it.
- `github-root.ts`: `githubRoots(api)` gives `GitHubRoot`, the platform's `Root` plus `api` and `secretKey` (`SCAFFOLD_SECRET_KEY` read at each use, as a `SecretKeyState`), once per opened database (like Docs' `docsRoot`).
- `container.ts`: `createGitHubServices(root, scope, platform, needs)`, the composition root: `githubConnection`, `spaceRepos`, `pullRequests`, `pullRequestSync`, `prAutomation`, `prBackfill`.
- `db/schema.ts`: `GitHubDB extends PlatformDB`: `github_connection`, `github_space_repos`, `github_pull_requests`, `github_task_pull_requests`, `github_repo_sync`.
- `db/migrations/`: `github/0001_github` (the connection table), `github/0002_space_repos`, `github/0003_pull_requests`, `github/0004_repo_sync`, `github/0005_acted_state` (marks the links that existed before it handled).
- `shared/db.ts`: `Db` bound to `GitHubDB`.

## `entities/connection/` (github.md §3, D63): the instance's one token

- `connection.table.ts`: one row, id `github`: `token_sealed` by platform-core's `SecretBox` for the purpose `github_connection.token`, `key_id`, `login`, `token_last4`, `scopes`, `expires_at`, who and when.
- `connection.dto.ts`: `GitHubConnectionDTO`, with `status` `ok | locked | expired` and `status_reason`; `GitHubConnectionSummaryDTO`, what members see.
- `connection.shapes.ts`: `connectGitHubShape`.
- `connection.repository.ts`.
- `connection-token.ts`: the purpose, the row id, the CLI command.
- `secret-key-state.ts`: `readSecretKey`: the key, or why there is none, never thrown.
- `connection-state.ts`: `connectionState`, pure: `locked` when the key is unset, malformed or not the row's `key_id`; `expired` past `expires_at`.
- `connection.service.ts`: `ConnectionService`, `svc.services.githubConnection`: `status`, `connect` (the key checked, then GitHub's viewer, then the token stored sealed, replacing an earlier one), `disconnect`.
  - Changes need a human admin on their own connection (D48, D50); activity never holds the token.
- `github-clients.ts`: `GitHubClients.client(db)`, the one place the token is decrypted, straight into the API factory; not exported from the package; the services that call GitHub take it through their constructors.

## `entities/space-repo/` (github.md §4, D64): the repo a space works against

One per space; several spaces may share one. Archiving a space or disconnecting GitHub keeps the setting.

- `space-repo.table.ts`: `github_space_repos`: `space_id` key, GitHub's `repo_id` as text, canonical `owner`/`name`, `default_branch`, who and when.
- `space-repo.dto.ts`: `SpaceRepoDTO`, every field but `space` null when unset.
- `space-repo.shapes.ts`: `setSpaceRepoShape`.
- `repo-name.ts`: `parseRepoName` (`owner/name` or a github.com URL); `repoUrl`.
- `space-ref.ts`: `resolveSpace`: a key, id or `space://` link through the link registry, never tasker-core.
- `space-repo.repository.ts`.
- `space-repo.service.ts`: `SpaceRepoService`, `svc.services.spaceRepos`; activity with the space as subject.
  - `get`, for anyone.
  - `set`, admin-only: the repo read through `GitHubClients`; not connected, unknown or unreadable repo, refused token are VALIDATION with their own hints; the same repo again changes nothing.
  - `clear`, admin-only: answers `ClearedSpaceRepoDTO`, whose `cleared` names the removed repo; nothing to clear changes nothing.
- `space-repo.extensions.ts`: `SpaceRepoPart`: SpaceDTO's `github: { repo, url }`, absent when unset, matching Tasker's `SpaceDtoPart` structurally; passed in as `TaskerNeeds.spaceParts` in `scaffold-server/src/modules.ts`.

## `entities/pull-request/` (github.md §5, D65, D68): cached PRs and their links to tasks

- `pull-request.table.ts`: `github_pull_requests`, id `ghp_`, unique `repo_id` + `number`; the body isn't kept, only `body_refs`, JSON.
- `task-pull-request.table.ts`: `github_task_pull_requests`, keyed by task and PR: `source` `auto | manual`, `removed` null (live) `| unlinked | dropped`, `acted_state` for the automation; removed rows are kept, and only live ones are read as a task's PRs.
- `pr-matching.ts`, pure:
  - `refsIn`: refs in the branch and title.
  - `bodyRefs`: only after `Task:`, `Tasks:`, `Closes`, `Fixes`, `Resolves`, a list that ends at a blank line, a full stop or an aside in parentheses.
  - `matchRefs`: the given keys only, with where each ref was found.
- `task-ref.ts`: `resolveTask`: a task and its space through `task://` and `space://`.
- `pull-request-ref.ts`: `parsePullRequestRef`: a number, `owner/repo#N`, a URL or a `github-pr://` link.
- `pull-request-view.ts`: rows to DTOs, the link forms.
- `pr-activity.ts`: how entries read.
- `pull-request.dto.ts`.
- `pull-request.shapes.ts`: `linkPullRequestShape`, `unlinkPullRequestShape` (the MCP tools and the drawer's routes).
- `link-options.ts`: `LinkOptions`, how `PullRequestService.link` records a link (`backfill`).
- `pull-request.repository.ts`.
- `pull-request.service.ts`: `PullRequestService`, `svc.services.pullRequests`:
  - `upsertFromGitHub`, idempotent; an older snapshot than the cached one changes nothing. It writes the cache and its own entries under the PR's link, except for title, review and checks changes (D65 (4)).
  - Then the auto links, from the keys of the non-archived spaces that have the repo (archived ones known through the `space://` resolver's `archived`): dropped when a ref goes, live again when it returns, never over a tombstone; manual ones untouched. Then automation-state changes.
  - Only spaces whose repo row the transaction locked get auto links (`SpaceRepoRepository.lockSpacesOfRepo`, one by one in space id order, the one order every write on the PR's repo takes them in), so a repo cleared concurrently in one of them gets no auto link.
  - A PR whose cache and auto links wouldn't change is answered from reads, without the locks.
  - `link`: a PR of the task's space repo, fetched once; the repo rows of every space sharing it locked in that order for the rest of the transaction; clears a tombstone or makes a live auto link manual; one entry per call.
  - When the task's space's row was replaced by the same repo while `link`'s lock waited, the transaction is rolled back and run again rather than lock that row out of order; CONFLICT after three tries.
  - `unlink`: a tombstone, cache only. `forTask`.
  - Every entry is written once per linked task, subject the task's `task://tsk_...`, placed by `subjectActivity`, the PR's stable link in `changes`.
- `pull-request.extensions.ts`: `PullRequestDetail` (get_task's `pull_requests`) and `PullRequestSummary` (`pr_summary` from the most active live PR); both match Tasker's enrichers structurally; Tasker declares the fields in `task-pull-request.dto.ts`, and `modules.ts` passes them in.
- `pull-request.links.ts`: `PullRequestLinkResolver`: `github-pr://owner/repo/N` and `github-pr://ghp_...` from the cache, one query per batch, titled `#N title`, with "(merged)" or "(closed)".
  - Its `missingHint`, the `LinkResolver` option platform-core's `normalize` uses, says to link the PR or use its https:// URL.

## `entities/sync/` (github.md §6, D66): polling, per repository

The sync's own rows write no activity (D66 (8)); the upserts log the PR changes. The automation is run by the pass's adapter afterwards, not here.

- `repo-sync.table.ts`: `github_repo_sync`, keyed by GitHub's `repo_id`: `cursor`, `last_synced_at`, `last_attempt_at` (set with the lease), `relist_open`, `last_error`, `rate_limited_until`, `lease_until` and `lease_owner` (one id per pass).
- `repo-sync.repository.ts`:
  - `ensure`: an insert ignoring a conflict; also called by `SpaceRepoService.set`, which `rewind`s the cursor when a space gets a repo, so the repo's next pass is a first pass and that space's open PRs link.
  - `clearRateLimits`: called by `ConnectionService.connect`, since a new token has its own budget.
  - `requestRelist`: counts `relist_open` up.
  - `lease`: a conditional update of `lease_until`.
  - `renew`, `succeed` (keeps a cursor rewound, and a `relist_open` requested, during the pass), `fail` and `release`: each conditional on `lease_owner`, so a pass that lost its lease writes nothing.
- `repo-sync.extensions.ts`: `RelistOnUnarchive`, the `SpaceUnarchiveHook` the server passes Tasker as `TaskerNeeds.spaceUnarchiveHooks`: unarchiving a space with a repo calls `requestRelist`, so its next pass lists the open PRs again.
- `sync-window.ts`, pure: the 5-minute overlap, the 30-day first window, the 30-second freshness, the 10-minute lease renewed after every page.
- `rate-limit.ts`: the reserve of 100, `RateLimitReached`, `rateLimitOf`.
- `repo-sync.dto.ts`: `SyncReportDTO` (`skipped`: not connected, a locked or expired token; one `RepoSyncResultDTO` per repo with its `outcome`, `synced | fresh | busy | rate_limited | failed | stopped`) and `RepoSyncStatusDTO` (admins' `repos` on `GET /api/github/connection`).
- `repo-sync.shapes.ts`: `syncNowShape`.
- `pull-request-sync.service.ts`: `PullRequestSync`, `svc.services.pullRequestSync`:
  - `syncAll({ space?, freshMs?, signal? })`: the poller's pass over the distinct repos of the non-archived spaces, each under its lease, PRs fed to `upsertFromGitHub`; the cursor moves only when the walk got back to it.
  - A repo's first pass covers 30 days, then every open PR. Later passes list the open PRs again while one updated in the last day has pending checks (CI finishing doesn't change `updated_at`), and after a pass whose open PR older than the cursor couldn't be stored (`relist_open`).
  - A PR that can't be stored is recorded and the walk goes on, with the cursor stopping at it.
  - Below the reserve no further page is fetched (a page's `has_next`), so a walk whose last page is below it still completes.
  - One repo's failure is recorded on it and the others go on; a rate limit is the token's, so it stops the remaining repos of the pass too.
  - `syncNow` (any signed-in caller, with an optional stop `signal`) skips a repo a pass started on in the last 30 seconds, failed or not; the poller passes `freshMs` of half its interval, so replicas don't redo each other's passes.
  - `statuses`, admin-only, which `ConnectionService.status` adds as `repos`.

## `entities/automation/` (github.md §7, D67): the PR automation

- `automation-state.ts`: `automationState(pr)`: `draft | ready | merged | closed`, pure; also used for the pull requests' transition entries.
- `link-value.ts`: `linkValue`: that state while a link is live, `removed` once unlinked or dropped; what `acted_state` is compared with.
- `automation-settings.ts`: `GITHUB_PROCESS_SETTINGS`: `pr_opened_moves_to_review`, `pr_merged_moves_to_done`, off by default, passed as `TaskerNeeds.processSettings` in `modules.ts`.
- `github-persona.ts`: `GITHUB_PERSONA`, the shared `github` agent on `githubModule.sharedPersonas`.
- `automation-rules.ts`: `decide`, pure: the move, if any, never backwards, and the closed-unmerged comments.
- `automation-text.ts`: the comments, starting "PR #42 merged".
- `automation.repository.ts`: `pending` (links whose current value differs from `acted_state`, in SQL), `markHandled` (compare-and-set), `restore`.
- `automation-services.port.ts`: `AutomationTaskerServices`: Tasker's services typed structurally.
- `pr-automation.ts`: `PrAutomationService`, `svc.services.prAutomation.run(services)`:
  - Level-triggered; marks links handled with the settings off too; archived spaces' tasks are never moved.
  - The evidence gate's BLOCKED is turned into a comment; a CONFLICT or unexpected error is left pending for the next run; other refusals are reported as `refused`.
  - Overlapping runs never act twice: moves pass `expected_version`, which Tasker checks in its UPDATE, and a comment without a move is posted only by the run whose conditional mark wins (`claimThenPost`, D67 (7)).
- `automation-run.dto.ts`.
- `run-automation.ts`: `runPrAutomation(handle)`: acts as `github`, registering it on first use, so `via` is the handle's actor.
  - Every adapter that may change links calls it after its call: github-mcp's `link_pull_request`/`unlink_pull_request`, the drawer's pull request routes, sync now (HTTP and CLI) and the poller.

## `entities/backfill/` (github.md §7, §9): the one-off backfill from `metadata.pr`

- `metadata-pr.ts`: `metadataPullRequests`, pure: a URL or a list of them, github.com pull request URLs only; `inRepo`.
- `backfill-services.port.ts`: `BackfillTaskerServices`: Tasker's `queryTasks` and `getTask`, typed structurally.
- `pr-backfill.dto.ts`: `PrBackfillReportDTO`: spaces read, `linked`, `skipped` with a reason.
- `pr-backfill.shapes.ts`: `prBackfillShape`.
- `pr-backfill.service.ts`: `PrBackfillService`, `svc.services.prBackfill.run(svc.services, { space? })`, admin-only:
  - Each non-archived space with a repo, or the one asked for; its tasks' `metadata.pr` URLs of the space's repo (another owner/name is looked up once per run with `GitHubApi.repo`, so the repo's old name after a rename counts).
  - Linked through `PullRequestService.link(input, { backfill: true })` (`pull-request/link-options.ts`), which sets `acted_state` to the PR's automation state on that link, and on any auto link the PR's fetch made live when the PR is merged or closed, so the automation never acts on them; logs "... from its metadata.pr".
  - A live link or a tombstone is skipped before GitHub is called (and `link` leaves one that went live or was unlinked meanwhile, answering `left`, which the report counts as skipped), so a re-run changes nothing.
  - A failed link is reported and the run goes on; a repo GitHub refuses isn't tried again in that run; GitHub unreachable, rate-limited or refusing the token stops it.
  - A space's tasks are read in one `queryTasks` call, one snapshot; reaching its 5000-task cap is reported `complete: false`; an optional stop `signal` ends it before its next task, reported `stopped`.
- The route is `POST /api/github/backfill` (tracked by scaffold-server's `syncPasses`, which passes the shutdown signal); the CLI `scaffold github backfill [SPACE]` (`scaffold-admin` is only an alias of `scaffold`, D89 (1)); no MCP tool.

## `api/` (github.md §8, D68): the GitHub client

- `github-api.port.ts`: `GitHubApi`: `viewer`, `repo`, `pullRequestsUpdatedSince` and `openPullRequests` (async iterables of pages, newest `updated_at` first, each page saying whether another follows, `has_next`), and `pullRequest`; every result with the `RateLimit` it saw; `GitHubApiFactory`.
- `github-api.types.ts`: snake_case results: `GitHubViewer`, `GitHubRepo`, `GitHubPullRequest`, `PullRequestPage`, `RateLimit`.
- `github-api-error.ts`: `GitHubApiError`, a `ScaffoldError` with a `reason`: `unauthorized`, `forbidden`, `not_found`, `rate_limited` (with `retryAt`), `invalid`, `unavailable`.
- `pr-normalize.ts`: the GraphQL fields asked for and `normalizePullRequest`: state, draft, review decision, `statusCheckRollup` to `checks`.
- `rate-limit-headers.ts`: `rateLimitFromHeaders`.
- `token-expiry.ts`: `parseExpiry`.
- `invalid-since.ts`: the validation error for a `since` that isn't a time, raised before GitHub is called.
- `fetch-github-api.ts`: `FetchGitHubApi`: plain `fetch`, REST for the viewer and a repo, GraphQL for pull requests.
  - Base URL, page size, timeout (30 s per call), `fetch` and clock are options.
  - Rate limits come from GraphQL's `rateLimit` or the `x-ratelimit-*` headers; it retries at the window's reset only when it is spent, else after a minute (a secondary limit).
  - A typed GraphQL error with data beside it is partial (a field the token can't read comes back null) and is returned as the result's `partial` (type, field path, message).
  - An untyped one (GitHub failing inside the query) or a pull request a page left out fails the call, so a sync never moves past what it didn't get.
  - Errors quote GitHub's message, never headers, and redact the token.

## Tests

Tests never reach the network:
- `test/fake-github.ts`: `FakeGitHub`, which backs every service test: repos (a renamed one still resolves by its old name, as GitHub redirects), pull requests, a clock, reopening clears `closed_at`/`merged_at`, `failNext` and `rateLimitNext` (one call fails, its error reporting nothing remaining; `rateLimit` is unchanged), a `calls` log.
  - Its `factory` gives a client per token, checked against `validTokens`.
- `test/fetch-github-api.test.ts`: the client against a stubbed `fetch`.
