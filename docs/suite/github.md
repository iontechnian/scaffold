# GitHub

**Status: built** (GH-1 to GH-12, 2026-12). Open: GH-13, the webhook receiver (waits for Q11), and GH-14, ideas. The current layout is in `packages/github-core/CLAUDE.md` and `packages/github-mcp/CLAUDE.md`; this note keeps the design and its reasons and isn't updated per task, so where it and the code disagree, the code and the package notes are right.

The GitHub integration connects scaffold to the pull requests where the work on its tasks lands. An admin connects the instance to GitHub once, assigns each space the repository it works against, and from then on the pull requests of that repository link themselves to tasks: a task shows its PRs and their state (draft, open, merged, closed, review decision, checks), and a space can opt in to moving its tasks when their PRs open or merge. Today an agent records its PR by hand in `metadata.pr` and moves the task itself; with this, the tracker sees the PR directly. Tasks in the **GH** space built it. Decisions D62 to D68 and question Q11 record the choices below with their reasons.

## 1. Where the code lives

A new module, `github`, in two packages, laid out like Docs and Diagram (decisions.md D62). It reaches Tasker only through links, ports and needs, so tasker-core never imports it, and Tasker never needs it: an instance that never connects GitHub has empty tables and no change in behaviour.

```
packages/github-core/src/
  module.ts                githubModule: name "github", migrations "github/NNNN_name", links, sharedPersonas ["github"],
                           linksWith(needs), createServices
  needs.ts                 GitHubNeeds: subjectActivity (Tasker's TaskerSubjectActivity, as Docs takes it)
  container.ts             createGitHubServices(root, scope, platform, needs)
  github-root.ts           github's root dependencies: the GitHubApi factory and the secret box, once per opened database
  api/
    github-api.port.ts     GitHubApi: viewer, repo, PRs updated since, open PRs, one PR (§8)
    fetch-github-api.ts    the fetch implementation (REST + GraphQL); rate-limit-headers.ts and token-expiry.ts read its headers
    github-api.types.ts    what the port returns: GitHubViewer, GitHubRepo, GitHubPullRequest, RateLimit
    pr-normalize.ts        GraphQL/REST shapes to GitHubPullRequest (state, draft, review decision, checks)
  entities/
    connection/            the instance's token (§3): table, dto, shapes, repository, service, index
    space-repo/            a space's repo (§4): table, dto, shapes, repository, service, space-repo.extensions.ts
                           (the SpaceDtoPart Tasker takes as a need), index
    pull-request/          cached PRs and their task links (§5): table, dto, shapes, repository, service,
                           pr-matching.ts (pure: refs in branch, title, body), pull-request.links.ts (github-pr://),
                           pull-request.extensions.ts (PullRequestDetail, PullRequestSummary: Tasker's enrichers), index
    sync/                  polling (§6): repo-sync.table.ts (cursor, lease, last error per repo), pull-request-sync.service.ts,
                           rate-limit.ts, index
    automation/            status moves on PR events (§7): automation-state.ts (automationState(pr)), pr-automation.ts (the runner
                           over pending links), run-automation.ts (runPrAutomation(handle), what adapters call), process-setting
                           definitions, index
  db/schema.ts             GitHubDB extends PlatformDB
  db/migrations/           github/0001_github, ...
test/fake-github.ts        the in-memory GitHubApi every test uses; tests never reach the network

packages/github-mcp/src/
  module.ts                githubMcp
  context.ts               its Services: the platform's, Tasker's (for task refs) and GitHub's
  instructions.ts          GitHub's section of the server instructions
  tools/pull-requests.ts   link_pull_request, unlink_pull_request

packages/platform-core/src/shared/secret-box.ts   AES-256-GCM sealing under SCAFFOLD_SECRET_KEY (§3)
packages/scaffold-server/src/
  modules.ts               one line: withNeeds(githubModule, { subjectActivity }), mcp: githubMcp; and Tasker's needs
                           gain the GitHub enrichers, space part and process settings
  routes/github.ts         the module's route group: github-connection.ts, github-repos.ts, pull-requests.ts, github-sync.ts
  github-poller.ts         starts and stops the sync loop with the HTTP server (§6)
packages/scaffold-cli/src/commands/
  github.ts, github-repo.ts, github-sync.ts   scaffold github ... over HTTP (D89)
packages/scaffold-web/src/
  api/github.ts, components/github/ (connection screen, PrList, PrBadge), styles/github.css
```

The module is always loaded by the server, like the others (decisions.md D40): its migrations run and its link scheme resolves. `SCAFFOLD_MCP_MODULES` without `github` hides its two tools, nothing else. Without a connection, sync does nothing and the tools and routes answer with a hint to connect first.

### Ports and needs

Everything crosses the module boundary through the composition in `scaffold-server/src/modules.ts` (decisions.md D5, D38):

| Direction | What | How |
| --- | --- | --- |
| GitHub -> Tasker | Task refs found in a PR (`TASKER-15`) to task ids | the link registry: `task://TASKER-15` normalized to `task://tsk_...` (`platform.links`), in the write's transaction |
| GitHub -> Tasker | A space's key and its existence | `space://` links, likewise |
| GitHub -> Tasker | PR entries in the task's history | entries with the task's `task://` link as subject, placed by `GitHubNeeds.subjectActivity`: Tasker's existing `TaskerSubjectActivity` (the `task_id`/`space_id` columns) |
| GitHub -> Tasker | Moving a task, commenting, reading a process setting | at call time, through the merged services of a handle acting as `github` (§7); never by importing tasker-core |
| Tasker <- GitHub | `pull_requests` on get_task, `pr_summary` on summaries | `TaskerNeeds.detailEnrichers` / `summaryEnrichers`, as Docs' attachments |
| Tasker <- GitHub | `github` on SpaceDTO (so on get_overview and `space://`) | a new `TaskerNeeds.spaceParts`, appended to Tasker's own `SpaceDtoPart`s |
| Tasker <- GitHub | The two automation settings | a new `TaskerNeeds.processSettings`: extra definitions added to a settings registry that replaces the static `PROCESS_SETTINGS` (§7) |

`spaceParts` and `processSettings` are new needs; GH-4 and GH-8 add them to tasker-core. `spaceParts` is a small change in `needs.ts` and `container.ts`; `processSettings` also turns the static settings constant into a registry (§7).

## 2. Vocabulary

- **Connection**: the one GitHub credential of the instance (§3).
- **Space repo**: the repository a space works against, `owner/name` (§4). Several spaces may share one repo.
- **Pull request** (PR): GitHub's, cached in scaffold with the fields in §5. Identified by repo and number.
- **Link** (PR to task): a row saying a PR belongs to a task, made automatically (`auto`) or by hand (`manual`). Not to be confused with a platform link (URI); a PR's URI is `github-pr://owner/repo/42`.
- **Sync**: fetching what changed on GitHub since the last time (§6).

## 3. The connection

Decided in D63.

- **One instance-wide credential**, a GitHub **fine-grained personal access token** with read-only repository access to the repos the spaces use: *Metadata: read* (always included), *Pull requests: read*, *Commit statuses: read*, and *Contents: read* (check runs, for the combined checks state; GH-7's manual run confirms the minimal set and the connection screen lists it). A classic token works too (GitHub accepts it); the docs recommend fine-grained. A GitHub App (per-repo installs, short-lived tokens, built-in webhooks) is the later step (GH-14). A fine-grained token covers one owner (a user or an organisation): spaces whose repos belong to different owners need the App, or a classic token.
- **Stored encrypted**, in `github_connection` (one row, id `github`): `token_sealed` (text), `key_id`, `login`, `token_last4`, `scopes` (when GitHub reports them: classic tokens' `X-OAuth-Scopes`), `expires_at` (from `GitHub-Authentication-Token-Expiration`, when set), `connected_by`, `connected_at`, `verified_at`.
- **Encryption** is platform-core's `SecretBox` (`shared/secret-box.ts`), so a later credential (the webhook secret, another forge) reuses it: AES-256-GCM with a random 96-bit IV per seal, the purpose (`"github_connection.token"`) as additional authenticated data, stored as text `v1.<iv>.<tag>.<ciphertext>` (base64url). The key is `SCAFFOLD_SECRET_KEY` (`readEnv("SECRET_KEY")`): 32 bytes as base64 or hex (`openssl rand -base64 32`); anything else is refused at use with a hint. `key_id` is the first 8 hex characters of the key's SHA-256, so a changed key is reported as such ("the token was stored under another SCAFFOLD_SECRET_KEY; reconnect") rather than as a decryption failure. No default value anywhere (compose files, Dockerfile): an install that never connects GitHub needs no key.
- **Without the key** `connect` refuses (`VALIDATION`, hint naming `envName("SECRET_KEY")` and how to generate one); an existing connection shows `status: "locked"` and sync skips with that reason.
- **Connect verifies first**: `connect(token)` calls the API's viewer (`GET /user`) and stores only if GitHub accepts it, recording the login, expiry and scopes. A refused token is `VALIDATION` with GitHub's message and a hint (expired, wrong permissions). Reconnecting replaces the token; `disconnect` deletes the row (space repos, cached PRs and links stay; sync reports "not connected").
- **Never returned**: the DTO is `{ connected, status: "ok" | "locked" | "expired", login, token_last4, scopes, expires_at, connected_by, connected_at, verified_at }`. The decrypted token exists only inside github-core's API client factory: no DTO, activity summary, log line or error message carries it, and errors from GitHub are re-worded without echoing request headers.
- **Admin-only, humans only, never MCP** (as tokens, D50): `ConnectionService` calls `requireAdmin` and refuses an agent caller or a persona connection (`FORBIDDEN`), so the secret never passes through an agent's transcript and an admin agent token can't replace it. HTTP: `GET`, `PUT` (body `{ token }`, answers with `Cache-Control: no-store`), `DELETE /api/github/connection`; any signed-in caller may `GET` it, members getting only `connected` and `login`. CLI (the `scaffold` command, D89): `scaffold github connect` (token from stdin or `SCAFFOLD_GITHUB_TOKEN`, never argv), `github status`, `github disconnect`. Every change writes activity ("alice connected GitHub as octocat (token ending 9fQ2)"), never the token.

## 4. A space's repo

Decided in D64.

- **One repo per space** (`github_space_repos`: `space_id` primary key, `repo_id` (GitHub's numeric id, as text), `owner`, `name`, `default_branch`, `set_by`, `set_at`). **A repo may serve several spaces**: this repository holds the TASKER, SCAFF, PLAT, DOCS, DIAG and GH spaces' work, so all of them name `iontechnian/scaffold`. Several repos per space, or a repo per list, are GH-14 ideas.
- **Checked on save**: `set(space, "owner/name")` reads the repo through the connection (`GET /repos/{owner}/{name}`) and stores its id, canonical `owner/name` and default branch. Not connected, unknown repo and no access are each `VALIDATION` with a hint (connect first; check the spelling; give the token access to the repo). The stored `repo_id` keeps the setting valid across a rename on GitHub; sync refreshes `owner`/`name`.
- **Admin-only** (`requireAdmin`); activity with the space as subject ("alice set WEB's GitHub repo to acme/web"). HTTP `GET`/`PUT`/`DELETE /api/spaces/:space/github`; CLI `scaffold github repo set <SPACE> <owner/name>` and `github repo clear <SPACE>`. Archiving a space keeps the setting, but the space drops out of GitHub's work: it isn't synced, its key no longer counts when matching refs (§5), and the automation never moves its tasks (§7). A repo it shares with a live space is still synced for that space.
- **Shown on the space**: a `SpaceDtoPart` from github-core adds `github: { repo: "owner/name", url }` to SpaceDTO, so get_overview, `space://KEY` and the web's space settings show it. Absent when the space has no repo, so other spaces look as before (like `folders`).

## 5. Pull requests and their links to tasks

Decided in D65.

### What is cached

`github_pull_requests`, one row per PR scaffold has seen (`id` `ghp_...`, unique on `repo_id` + `number`):

| Column | Meaning |
| --- | --- |
| `repo_id`, `owner`, `name`, `number`, `url` | which PR |
| `title`, `body_refs` | the title, and the task refs found in the body (the body itself isn't kept) |
| `state` | `open` \| `closed` \| `merged` |
| `draft` | 0/1 |
| `head_branch`, `base_branch` | |
| `author` | the GitHub login |
| `review_decision` | `approved` \| `changes_requested` \| `review_required` \| null (GitHub's `reviewDecision`) |
| `checks` | `passing` \| `failing` \| `pending` \| null: the head commit's combined status and check runs (`statusCheckRollup`: SUCCESS; FAILURE or ERROR; PENDING or EXPECTED; none) |
| `merged_at`, `closed_at`, `gh_updated_at` | GitHub's times (ISO text) |
| `synced_at` | when scaffold last wrote the row |

Dialect-neutral columns only (text and integer, ISO timestamps).

The **automation state** of a PR is one value derived from `state` and `draft` by `automationState(pr)` (`automation/automation-state.ts`, pure): `draft` (open and a draft), `ready` (open, not a draft), `merged` or `closed`. It is what the automation records and compares (§7); `state` alone can't tell a draft from a PR ready for review, and `draft` alone says nothing once the PR is merged or closed.

### Which tasks a PR belongs to

`github_task_pull_requests`: `task_id`, `pull_request_id` (together the key), `source` (`auto` \| `manual`), `removed` (null for a live link, `unlinked` for a tombstone left by unlinking by hand, `dropped` for an auto link whose ref disappeared), `linked_by`, `linked_at`, and `acted_state` (the automation state the automation last handled for this link, or `removed` once it has handled the link's removal, §7; null until then). Only live links (`removed` null) count anywhere a task's PRs are read: get_task, summaries, the automation's rules.

- **Automatic** links come from `pr-matching.ts`, a pure function: it finds task refs in the **head branch** (`TASKER-15-folders-between-space-and-list`, as docs/task-workflow.md names branches), the **title** (`TASKER-15: Folders ...`) and, in the **body**, only after a keyword: `Task:`, `Tasks:`, `Closes`, `Fixes`, `Resolves` (case-insensitive, then a list of refs). A ref is `KEY-N` with word boundaries and a case-insensitive key, and only keys of the **non-archived** spaces that have this repo count (§4). Refs that don't name an existing task are ignored.
  - Why not any ref in the body: a PR body routinely mentions other tasks (follow-ups, dependencies, the tasks a design PR updates), and with automation on, a stray mention would move someone else's task to review.
- **Auto links follow the PR**: each upsert recomputes them; a ref that disappears (a corrected title) marks its auto link `dropped`, with activity, and the ref coming back makes it live again. Manual links are never removed by sync.
- **Manual links** link a PR the text doesn't name (`link(task, url | number)`); the PR must be in a repo of the task's space, and linking fetches it once so the cache is fresh. **Unlinking** marks the link `unlinked`, a tombstone, so the next sync doesn't bring an auto link back; linking it by hand again makes it live (`manual`). Removed rows are kept rather than deleted because the automation handles a removal like any other change (§7).
- **Many to many**: one PR can link several tasks, and a task can have several PRs.
- Linking, unlinking and a linked PR's state changes (opened, ready for review, merged, closed, reopened) are logged **once per linked task, with the task's `task://tsk_...` link as subject** (as Docs' attachments are placed through `subjectActivity`, which maps `task://` subjects to the task's `task_id`/`space_id`), so they show in the task's history ("PR #42 merged", "PR #42 linked to TASKER-15 by its branch name"); the PR's `github-pr://` link goes in the entry's details. A PR can't be the subject itself: it may belong to several tasks, and `subjectActivity` places a subject in one task's history. Title, review and checks changes update the cache without an entry, to keep the history readable.

### How tasks show them

- **get_task** gets `pull_requests` (from `PullRequestDetail`, a `TaskDetailEnricher`), in PR number order: `{ uri, repo, number, url, title, state, draft, review_decision, checks, head_branch, base_branch, author, merged_at, updated_at, linked: "auto" | "manual" }`. Removed links aren't listed. Absent when the task has no live link.
- **Task summaries** get `pr_summary: { count, state, checks }` (from `PullRequestSummary`), for board badges: `state` is that of the most active PR (open, then draft, then merged, then closed) and `checks` that PR's checks, over live links. Absent when the task has none. One grouped query per batch.

### `github-pr://` links

Decided in D68. `github-pr://owner/repo/42` is the readable form, `github-pr://ghp_...` the stable one (D27), resolved from the cache by `pull-request.links.ts` on `githubModule.links`, one query per batch. `describe` gives the title (`#42 Folders between Space and List`) and whether the PR is closed or merged; it has no `parent`, since a PR may belong to several tasks. A PR scaffold hasn't cached is `NOT_FOUND` with the hint to link it (`link_pull_request`) or use its `https://` URL, which is always accepted unchecked. Docs, evidence `link` sections and diagram nodes can then name PRs; the web app's link table opens `github-pr://` links on GitHub.

## 6. Sync

Decided in D66.

- **Polling is the baseline**: it works for a local install with no public URL. A loop started by the HTTP server (`github-poller.ts`) runs `PullRequestSync.syncAll()` every `SCAFFOLD_GITHUB_SYNC_INTERVAL` seconds (`readEnv`; default 120; `0` turns it off), and stops on shutdown. The host commands (`scaffold server ...`) and tests never start it.
- **Per repo, not per space**: the distinct repos of non-archived spaces, each with a row in `github_repo_sync` (`repo_id`, `cursor`, `last_synced_at`, `last_error`, `rate_limited_until`, `lease_until`). The row is created with an insert that ignores a conflict (`onConflict doNothing`, both dialects) when a space's repo is set and again before each lease, so two replicas never race to create it.
- **Incremental**: one GraphQL query per page lists the repo's PRs by `UPDATED_AT` descending, with every cached field (review decision and checks included, so no per-PR calls), and stops at the first PR updated before the cursor minus an overlap of 5 minutes (so PRs updated at the cursor's instant or while pages shift are seen again; upserts are idempotent). **The cursor moves only when a pass reaches it**: the newest `updated_at` of a pass is kept aside and written as the new cursor when the walk gets back to the old one; a pass cut short (rate limit, error, shutdown) leaves the cursor where it was, so the next pass covers the gap again. The first sync of a repo has no cursor: it walks back 30 days, then runs a second query for every open PR (`states: OPEN`), so an open PR untouched for longer still links. Since CI finishing doesn't change a PR's `updated_at`, a pass also lists the open PRs again while a cached open PR's checks are `pending`. When a space is given a repo, the repo's cursor is cleared, so its next pass is a first pass again and open PRs that already name the space's tasks link (upserts of PRs already cached change nothing). When a space with a repo is unarchived (its key matched no refs while it was archived, D65), the repo's `relist_open` is counted up in the unarchive's transaction (Tasker's `SpaceUnarchiveHook`, GitHub's `RelistOnUnarchive`, GH-19), so its next pass lists the open PRs again and older open PRs naming the space's tasks link; the cursor stays, and a request made while a pass runs survives it (the pass reads the row again once it holds the lease, and writes its own `relist_open` only if the value is still the one it read then). A PR that can't be stored is recorded in `last_error` and the walk goes on; the cursor stops at it, so the next pass tries it again (one from the open-PR listing that is older than the walk's reach sets `relist_open`, and the next pass lists the open PRs again). The pending-checks re-read counts only PRs updated on GitHub in the last day, so a check that never reports doesn't make every pass list every open PR. A rewind made while a pass runs survives it: the pass writes its cursor only if the cursor is still the one it started from. Each changed PR goes through `PullRequestService.upsertFromGitHub`, which updates the cache, recomputes the auto links and logs activity in one transaction; the automation (§7) runs once after the pass, started by whoever started the pass.
- **One poller at a time**: the poller skips a repo synced within half its interval, so with two replicas the second one's timer doesn't redo what the first just did; a repo is synced only by the process that took its lease (a conditional update of `lease_until`, dialect-neutral, with `lease_owner` naming the pass, so only that pass renews, records and releases it), so two server replicas on one Postgres don't double the work or the activity. A lease lasts 10 minutes and is renewed after every page, so only a process that died lets it run out; a pass that lost it stops and writes nothing.
- **Rate-limit aware**: the client reads `x-ratelimit-remaining`/`x-ratelimit-reset` (and GraphQL's `rateLimit`); below a reserve (100 points) or on a 403/429 with `retry-after`, the repo's `rate_limited_until` is set and the sync stops there until then. The reserve is checked before fetching another page: each page says whether another follows (`has_next`), so a page below the reserve is used and, if it was the last, the walk completes; otherwise no further page is fetched. Connecting a new token clears every repo's `rate_limited_until` and the error that reported it. Since the budget is the token's, a rate limit also stops the rest of that pass: the remaining repos are recorded rate-limited until the same time without calling GitHub. One repo's failure (no access, a renamed repo) is recorded in its `last_error` and doesn't stop the others. A complete pass on which GitHub withheld fields (a partial GraphQL result: the token can't read checks, say) still moves the cursor and records what was withheld as `last_error`, so admins see the missing permission.
- **Sync now**: `POST /api/github/sync` (optionally `{ space }`) and `scaffold github sync [SPACE]` run the same code at once, taking the same leases; the web's Refresh button calls it. Any signed-in caller may trigger it (it only reads GitHub), but a repo a pass started on less than 30 seconds ago (`last_attempt_at`, whether that pass completed, failed or was cut short) is skipped and reported as fresh, so repeated presses or a looping client can't spend the token's budget; the per-repo status (last synced, last error, rate-limited until) is shown to admins in `GET /api/github/connection`.
- **Webhooks later**: a `POST /api/github/webhook` receiver for instant updates would check GitHub's signature, re-fetch the PR the event names through the API and feed it to the same `upsertFromGitHub`, with polling as the safety net. It would be a third unauthenticated route in `scaffold-server/src/auth.ts`, which the root `CLAUDE.md` asks to keep narrow, so it waits for the person's answer to Q11 (GH-13).

## 7. Status automation

Decided in D67.

- **Two process settings, off by default**, defined by github-core and passed to Tasker as `TaskerNeeds.processSettings`, so they resolve, show (get_overview's and get_task's `process`, Space settings' Process section) and are set (`scaffold settings set`, only by human admins, D46 (6)) exactly like Tasker's own:
  - `pr_opened_moves_to_review`: when a linked PR is open and not a draft, the task moves to its space's first `review` status, if it is in `backlog`, `todo` or `in_progress`.
  - `pr_merged_moves_to_done`: when every **live** linked PR of the task (removed links don't count, §5) is merged or closed and at least one is merged, the task moves to the first `done` status, if it isn't done or cancelled. This is checked whenever a linked PR merges **or closes**, and whenever a link of the task is removed, so a task whose last open PR is closed, or unlinked, after another merged still moves. A PR closed unmerged also adds a comment ("PR #42 was closed without merging").
- **Making this real takes more than a need**: `PROCESS_SETTINGS` is a static constant today (`ProcessSettingName` is its `keyof`, the set-setting shape is a `z.enum` built at import, the repository reads it directly). GH-8 replaces it with a settings registry built per container from Tasker's definitions plus `processSettings`, passed to the repository, service and view, with names checked at call time against the registry (VALIDATION listing the valid names) instead of by a static enum, in HTTP and the CLI alike.
- **Level-triggered and durable**: the automation doesn't act on transitions computed in memory, which a crash between the upsert's commit and the move would lose. Each link has `acted_state`, the value the automation last handled for it. A link's **current value** is its PR's automation state (`draft`, `ready`, `merged`, `closed`, §5) while it is live, and `removed` once it is unlinked or dropped. The runner takes the links whose current value differs from `acted_state` (never the PR's raw `state`, whose `open` would never equal `ready` or `draft`), evaluates the rules above against the task's current status and all its live linked PRs, acts, and then sets `acted_state` to the current value. A removed link only triggers the `pr_merged_moves_to_done` check for its task (the task's other links may now all be finished). A crash leaves the link pending, and the next run picks it up; acting twice is harmless because every move is checked against the current status first. So **creating a link counts as an event**: linking an already open PR by hand, or a ref added to a title, moves the task like a newly opened PR, and so does **removing one**. `acted_state` is updated whether a setting is on or off, so turning a setting on acts only on what happens afterwards, not on every old link. For the same reason GH-8's migration sets `acted_state` to the current value on every link that exists when it runs (links GH-5 to GH-7 created before the automation existed), and GH-9's backfill, which runs after GH-8, sets it on the links it creates. A task in an archived space is never moved: its pending links are marked handled without acting.
- **Never backwards**: nothing moves a task out of `review` to an earlier category, or out of `done`/`cancelled`; a reopened PR or a new commit changes nothing.
- **Who acts**: a built-in **`github`** agent persona ("GitHub"), declared in `githubModule.sharedPersonas`. github-core's services get a scope, not a `Scaffold` handle, so they can't switch persona themselves (Diagram's services likewise get Docs' services passed in at call time, D53). The runner is therefore started by the **adapters**, which hold a handle: after the call that may have changed links, they call `runPrAutomation(handle)` (`automation/run-automation.ts`), which takes the handle structurally (anything with `actingAs` and `services`, as platform-mcp's `McpHandle`), opens `handle.actingAs("github")` and runs `services.prAutomation.run(services)` on it, passing that handle's merged services in, so the runner calls Tasker's own services as `github` (`taskWrites.updateTask` with a `comment`, `comments.addComment`, the process setting read) and every hook, check and activity entry of a normal move applies. github-core types those services structurally; it doesn't import tasker-core. Each adapter passes its own handle, and `actingAs` records that handle's actor (or its `via`, for a persona) as `via`:
  - the poller (`github-poller.ts`), after each `syncAll()` pass: the server's base handle, so `via` is the server's own actor;
  - sync now (`POST /api/github/sync`, `scaffold github sync`): the request's `c.get("svc")` (the CLI calls the same route, D89), so `via` is the human or agent who pressed it;
  - linking and unlinking (`link_pull_request`/`unlink_pull_request` in github-mcp, and the task drawer's link and unlink routes): the tool call's handle (`s`, after persona resolution) or the request's `c.get("svc")`, so `via` is the real connection behind the caller.

  An upsert that runs inside a sync pass doesn't run the automation itself; the pass's adapter runs it once at the end, and since the runner is level-triggered, a link a crashed or skipped run left pending is handled by the next one, whoever starts it.
- **The evidence gate (D46) still holds**: `github` is an agent, so when the space requires evidence and the task has none, the move to review is refused by the gate as for any agent. The automation catches that `BLOCKED`, leaves a comment instead ("PR #42 is ready for review, but WEB requires evidence before review; add it with add_evidence, then move the task") and marks the link handled; it doesn't retry when evidence arrives later, since whoever adds the evidence moves the task, as the comment says. It never passes `override_evidence`.

## 8. The API client

Decided in D68.

- A **`GitHubApi` port** (`api/github-api.port.ts`) with what the module needs and nothing more: `viewer()` (login, scopes, token expiry), `repo(owner, name)`, `pullRequestsUpdatedSince(repo, since)` and `openPullRequests(repo)` (async iterators over pages) and `pullRequest(repo, number)`; each result carries the rate limit it observed.
- **Plain `fetch`** (`fetch-github-api.ts`): REST for the viewer and the repo (`api.github.com`, `Accept: application/vnd.github+json`, `X-GitHub-Api-Version`), GraphQL for pull requests, since only GraphQL gives the review decision and the combined checks in one query. No Octokit: the surface is five calls, and the dependency would bring retries and pagination we want to control for rate limits. The base URL is a constructor argument, so GitHub Enterprise Server is one option away (not exposed yet).
- **Tests never hit the network**: `test/fake-github.ts` is an in-memory `GitHubApi` (repos, PRs, a clock, scripted errors and rate limits) used by every service test; `fetch-github-api.ts` itself is tested against a stubbed `fetch`. The one manual check against a real repo is GH-7's, noted as evidence.

## 9. Agents (github-mcp)

- **Tools**: `link_pull_request` (`task`, `pull_request`: a URL, `owner/repo#42`, or a number in the task's space repo) and `unlink_pull_request` (`task`, `pull_request`), through `run()` with `actingAsShape`. No tool reads or sets the GitHub token, the space repo or the process settings.
- **Instructions** (`instructions.ts`, GitHub's section): name your branch `<REF>-<slug>` or put the ref in the PR title (or `Task: REF` in the body) and the PR links itself; get_task shows `pull_requests`; link by hand only what the text doesn't name. `metadata.pr` keeps working but is no longer needed; GH-9 links the PRs older tasks recorded there, with `scaffold github backfill [SPACE]` (manual links whose `acted_state` starts at the PR's automation state, as do auto links the fetch of a merged or closed PR makes, while an open PR's new auto links are acted on as a sync would; a URL with the repo's old name, from before a rename or transfer, counts as the repo's, as GitHub resolves it; a live link or one unlinked by hand is left alone, so running it again changes nothing).
- `docs/task-workflow.md` and the developer agent's prompt mention the auto-link (GH-6).

## 10. The web app

- **Connection screen** (admins, next to Access tokens): paste a token (a password field, never shown again), see login, expiry, scopes and the last four characters, and disconnect (GH-10); the per-repo sync status is added to it with sync (GH-7).
- **Space settings, GitHub section**: the repo with a link to it; admins set or clear it; a note when the instance isn't connected. Read-only for members (GH-11).
- **Task drawer, Pull requests section** (with Evidence and Attachments): each PR's number and title linking to GitHub, state badge, review decision, checks, head branch, author, last update, and whether it was linked automatically; link by URL or number, unlink, Refresh. Hidden when the space has no repo. **Cards** show a small PR state icon from `pr_summary` (GH-12).

## 11. Tasks

| Ref | Task | Depends on |
| --- | --- | --- |
| GH-1 | This document and its decisions | |
| GH-2 | github-core and github-mcp packages, module skeleton, the `GitHubApi` port | GH-1 |
| GH-3 | The connection: `SecretBox`, encrypted token, admin-only, HTTP and CLI | GH-2 |
| GH-4 | A space's repo, `TaskerNeeds.spaceParts` | GH-3 |
| GH-5 | Pull requests, links, matching, get_task and summaries, `github-pr://` | GH-3, GH-4 |
| GH-6 | MCP: `link_pull_request`, `unlink_pull_request`, instructions | GH-5 |
| GH-7 | Sync by polling, sync now | GH-5 |
| GH-8 | Status automation, `TaskerNeeds.processSettings`, the `github` persona | GH-5 |
| GH-9 | Backfill from `metadata.pr` | GH-8 |
| GH-10 | Web: connection screen | GH-3 |
| GH-11 | Web: space repo in Space settings | GH-4 |
| GH-12 | Web: Pull requests in the task drawer, PR badges on cards | GH-5 |
| GH-13 | Webhook receiver (Backlog; needs Q11) | GH-7 |
| GH-14 | Ideas: GitHub App, several repos per space, issues, other forges | |
