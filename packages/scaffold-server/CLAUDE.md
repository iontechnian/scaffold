# scaffold-server: notes for agents

The layout of `@scaffold/scaffold-server`, an adapter: it follows the same one-file-per-unit rule. Claude Code loads this file when you work in this package; the rules for the whole repo are in the root `CLAUDE.md`.

Adding a module: one line in `modules.ts` plus a route group and its line in `routes/index.ts`.

## Layout (`scaffold-server/src/`)

- `modules.ts`: the composition: every module the server loads, one line each (`{ core, mcp }`; `mcp` is optional, for a module without agent tools, none today), and `openServer`, which the server and the host commands open the database with.
  - It loads `runnerModule` after GitHub with Tasker's `TaskerSubjectActivity` (run entries in the task's history) and passes its `RUNNER_PROCESS_SETTINGS` to Tasker after GitHub's; it passes GitHub's `SpaceRepoPart` as Tasker's `spaceParts`.
- `index.ts`: config, `/mcp` (platform-mcp's `createMcpServer` with the modules `servedMcpModules()` picks, which applies `SCAFFOLD_MCP_MODULES`) and static file serving.
  - MCP is over HTTP only (decisions.md D88): there is no stdio entry point, and the repo's `.mcp.json` points Claude Code at `http://127.0.0.1:4317/mcp` with `Bearer ${SCAFFOLD_TOKEN}`.
  - Any first argument other than `start` goes to the host commands (`host/`) before anything starts.
- `auth.ts`: the auth middleware (`createAuthenticate`); see **Auth** below.
- `session-cookie.ts`: the session cookie (`scaffold_session`: httpOnly, `SameSite=Lax`, `Secure` over HTTPS or `X-Forwarded-Proto: https`).
- `csrf.ts`: the cookie path's CSRF check (`csrfRefusal`).
- `client-address.ts`: `clientAddress`, the address sign-in throttling counts (see `routes/session.ts` below).
- `env.ts`: types `c.get("svc")` (a `Scaffold` with every module's services) and `c.get("auth")` (how the request was authenticated: `token`, `session` with the cookie's id and expiry, or `none` for the narrow exceptions).
- `content-url-signer.ts`, `content-url-key.ts`, `sign-content-urls.ts`: the signed content URLs (decisions.md D41).
- `startup-notices.ts`: `startupNotices`, the startup lines for an instance from before: no users yet (`scaffold server init`), `SCAFFOLD_AUTH`/`SCAFFOLD_USER` still set, old `TASKER_*` names (no longer read) still set.
- `startup-database.ts`: `checkStartupDatabaseUrl` stops the server at startup on a missing or `sqlite:` database URL with the message and its hint (decisions.md D86).
- `github-sync-passes.ts`: `syncPasses`, which runs the sync and backfill routes' passes; shutdown stops and awaits them.
- `github-poller.ts`: `startGitHubPoller`, `githubSyncInterval` (`SCAFFOLD_GITHUB_SYNC_INTERVAL`, default 120 s, at most a day, `0` off; each pass skips repos synced within half the interval); started by `index.ts` on the base handle and stopped before the database closes on shutdown; the CLI never starts it.
- `admin.ts`: the `scaffold-admin` and `tasker-admin` bins, aliases of the scaffold CLI (D89 (1)): a notice on stderr, then `cli-alias.ts`'s `runCli` runs `scaffold` (`@scaffold/cli`'s bin beside the server, else `scaffold` on the PATH, else how to install it) with the same arguments.

### `host/`: the host commands (instance.md §4, D89 (3))

The scaffold CLI runs them as `scaffold server ...`. They act as the human admin `host` ("Server host" in activity).

- `host-command.ts`: `runHostCommand`, the usage.
- `init.ts`: `init --admin <user>`: migrate, create the first admin, refused once any user exists.
- `migrate.ts`.
- `reset-admin.ts`: over `UserService.restoreAdmin`; with `cli-token.ts`, both print a human admin token for `scaffold login`.
- `new-password.ts`, `read-secret.ts`: a password asked twice on a terminal, else stdin's first line.
- `host-io.ts`: `HostIo`, injectable for tests.

### `import-sqlite/`: the one-time SQLite importer (instance.md §1, D86 (5))

`scaffold server import-sqlite <file> [--data-dir <dir>]`, dispatched from `host-command.ts`; it all goes once the person's tracker has moved.

- `command.ts`: arguments, output.
- `import-sqlite.ts`: `importSqlite`: migrates an empty target to the source's migrations or checks they match, refuses rows, copies every table in one transaction with the foreign keys deferred, compares row counts.
- `copy-blobs.ts`: the blob store, `--data-dir`.
- `sqlite-source.ts`: the only code that loads `better-sqlite3`, an optional dependency, through a dynamic import typed locally.
- Its test copies `test/fixtures/sqlite-fixture/` (`tasker.sqlite` and `blobs/`, written by the last SQLite build, 500a9e4, with `test/fixtures/make-sqlite-fixture.mjs`, whose header says how).

### `routes/`

Routes are thin: `routes/<entity>.ts` exports `register<Entity>Routes(app)`, listed in its module's group (`routes/tasker.ts`, `routes/platform.ts`, `routes/docs.ts`, `routes/diagram.ts`, `routes/github.ts`, `routes/runner.ts`), and `routes/index.ts` mounts one group per module.

- `routes/body.ts`: validates JSON bodies against the shared shapes; `routes/query.ts`: query strings (`"true"`/`"false"` become booleans for boolean fields).
- `routes/claims.ts` (Tasker's group): `POST /api/tasks/:ref/claim` and `/release`, mirroring `claim_task` and `release_task` for the runner (D81 (9)).
- `routes/links.ts` (platform group): `GET /api/links?uri=...` describes links through the link registry for the web app (titles of a diagram's links, D54).
- `routes/diagram-ops.ts` (Diagram's group `routes/diagram.ts`): `POST /api/diagrams/:doc/ops` applies the canvas editor's ops through `svc.services.diagrams.applyOps` (D58); `routes/diagram-create.ts`: `POST /api/diagrams` creates one (`page` for a page-owned diagram, docs.md §10.4).
- `session.ts`, `users.ts`, `tokens.ts`, `cli-logins.ts`: see **Auth**.
- GitHub's group (`routes/github.ts`): `github-connection.ts`, `github-repos.ts`, `github-sync.ts`, `github-backfill.ts`, `pull-requests.ts`; see **GitHub**.
- The runner group (`routes/runner.ts`): `runners.ts`, `runner-spaces.ts`, `runner-work.ts`, `runs.ts`, `runner-usage.ts`, `runner-questions.ts`, `sandboxes.ts`, `briefings.ts`; see **Runners**.

## Auth in full

The root `CLAUDE.md` has the rule.

- Always on (D87): there is no `SCAFFOLD_AUTH`, `SCAFFOLD_USER`, loopback default or `X-Tasker-Actor`.
- The middleware resolves the bearer token via `svc.authenticate()` and puts a per-request service in `c.get("svc")`. Routes must use that, never the base `svc`, which only authenticates (its actor, `server`, never acts for a request).
- Order: a bearer token first (any `Authorization` header that isn't a valid bearer token is a 401, even with a cookie), then the session cookie on `/api` (not `/mcp`) via `svc.authenticateSession`, re-sending the cookie when the session's expiry slid forward and clearing it on a 401 (docs/suite/instance.md §2).
- CSRF: a cookie-authenticated request other than GET/HEAD/OPTIONS needs `X-Scaffold-Request: 1` and, when it has one, an `Origin` that is this server's (the request's, the forwarded one, or `SCAFFOLD_PUBLIC_URL`'s, which the refusal's hint and a startup line name for servers behind a proxy that rewrites `Host`).

### Exceptions on the base handle (all in `scaffold-server/src/auth.ts`; keep them that narrow)

- The upload PUT (`PUT /api/uploads/upl_...?t=<secret>`, docs.md §4, `isUploadPut`): its one-time secret is the credential.
- A GET or HEAD of `/api/assets/ast_.../content?t=<expiry>.<hmac>` with a valid, unexpired signature for that asset (`signedContentRead`, decisions.md D41), so `<img>`/`<video>` load without the token. `sign-content-urls.ts` signs every `content_url` in `/api` responses with the key in `<data dir>/content-url.key` (`content-url-key.ts`, `content-url-signer.ts`).
- Signing in, `POST /api/session` (`isSignIn`), after the same CSRF check.
- The CLI's browser sign-in calls, `POST /api/cli-login/start` and `POST /api/cli-login/poll` (`isCliLoginExchange`, D97): before the CLI has a credential; polling's device code is its credential. No CSRF check, since they read no cookie.

### Auth routes

- `routes/session.ts`:
  - `POST`: sets the cookie; 401 for a wrong password or unknown user alike, 403 for a disabled user, 429 with `Retry-After` while the username or the client address is throttled.
  - The address is `client-address.ts`'s `clientAddress`: the rightmost `X-Forwarded-For` entry that isn't a trusted proxy when the socket's peer is one of `SCAFFOLD_TRUSTED_PROXIES` (`trustedProxies`, addresses or CIDR ranges, parsed at startup by `index.ts`, which also prints a line when it is unset); none for any other private or loopback peer (a shared gateway); else the peer.
  - `DELETE`: ends the cookie's session even when a bearer token authenticated the request, clears the cookie.
  - `GET`: who the request acts as: `actor`, `role`, `via`, `method`, `expires_at`.
- `routes/users.ts`: `GET`/`POST /api/users`, `PUT /api/users/:id/password` (admin reset), `PUT /api/users/me/password` (your own, with the current one; your other sessions end), `POST /api/users/:id/disable` and `/enable`, `DELETE /api/users/:id/sessions` (`me` for your own); admin checks are in `UserService`/`SessionService`. Tests share `test/session-test-app.ts`.
- `routes/cli-logins.ts` (platform group): the exchange above, and the web app's approval routes, `GET /api/cli-login/requests/:code` and `POST .../approve` and `.../deny`, which need a person signed in as themselves (`svc.services.cliLogins`); start's RATE_LIMITED is 429 with `Retry-After`.
- `routes/tokens.ts`: `/api/tokens`. Token management is over HTTP for the web app's Access tokens screen and in the CLI, never over MCP, so a secret never passes through an agent's transcript (decisions.md D50).
  - It calls `svc.services.tokenAccess` (`TokenAccessService`), which refuses agents and persona connections (403).
  - A human manages their own and their agents' tokens and makes CLI tokens for themselves (`POST /api/tokens/cli`, their role or lower, D95); an admin everyone's.

## GitHub (group `routes/github.ts`)

- `routes/github-connection.ts`: `/api/github/connection` (the PUT answers with `Cache-Control: no-store`); with `scaffold github connect|status|disconnect` (scaffold-cli) it calls `svc.services.githubConnection`, which needs a human admin on their own connection; no MCP tool (the token follows D50's rule, decisions.md D63).
- `routes/github-repos.ts`: a space's repo (D64), `GET`/`PUT`/`DELETE /api/spaces/:space/github`, and `scaffold github repo set|show|clear`, over `svc.services.spaceRepos`.
- `routes/github-sync.ts`: sync (D66), `POST /api/github/sync` (any signed-in caller) and `scaffold github sync [SPACE]` call `svc.services.pullRequestSync.syncNow`; the route runs its pass through `syncPasses`.
- `routes/github-backfill.ts`: the backfill from `metadata.pr`, `POST /api/github/backfill` (`{ space }`, admin-only in the service; `scaffold github backfill [SPACE]`), over `svc.services.prBackfill.run(svc.services, ...)`, run through `syncPasses` so shutdown stops it before its next task and waits for it; it doesn't run the automation, since its links start handled.
- `routes/pull-requests.ts`: the drawer links and unlinks a task's pull requests through `POST /api/tasks/:ref/pull-requests` (`{ pull_request }`) and `DELETE /api/tasks/:ref/pull-requests?pull_request=...`, over `svc.services.pullRequests` `link`/`unlink`; reading them is get_task's `pull_requests`.

## Runners (group `routes/runner.ts`; docs/suite/runner.md, D74, D77)

The CLI is `scaffold runner list|show|assign|unassign|remove`, `scaffold run list|end` and `scaffold sandbox list|show|apply` (scaffold-cli). The runner module's MCP part has one read-only tool, `list_runs`.

- `routes/runners.ts`: `GET`/`POST /api/runners`, `GET /api/runners/:runner`, `POST /api/runners/:runner/heartbeat` (a runner registers and beats with its own agent token); `DELETE /api/runners/:runner`: an admin removes one, admin-only in the service (D79).
- `routes/runner-spaces.ts`: `PUT`/`DELETE /api/runners/:runner/spaces/:space`, admin-only in the service.
- `routes/runner-work.ts`: `GET /api/runners/:runner/work?limit=`, over `svc.services.releasedWork.list(svc.services, ...)`, so Tasker's services are the request's.
- `routes/runs.ts`: `GET`/`POST /api/runners/:runner/runs` (open runs; open one), `GET /api/runs?task=`, `GET`/`PATCH /api/runs/:run`, `POST /api/runs/:run/stages`, `PATCH /api/runs/:run/stages/:stage`, `POST /api/runs/:run/decisions`; writes only by the runner's own actor, checked in the services, except `POST /api/runs/:run/end`, an admin ending a lost runner's run (D80).
- `routes/runner-usage.ts`: `GET /api/runner-usage`, usage against budgets per runner and in total (D85).
- `routes/runner-questions.ts`: a runner's open questions, `GET /api/runners/:runner/questions`, over `svc.services.runQuestions.list(svc.services, ...)`, for anyone signed in; the web's Runners screen reads them.
- `routes/sandboxes.ts`: sandbox definitions (runner.md §2, D83), over `svc.services.sandboxes.*(svc.services, ...)` so spaces are read through the request's Tasker services.
  - `GET /api/sandboxes`, `GET /api/sandboxes/:sandbox`: anyone signed in.
  - `POST /api/sandboxes`, `PUT /api/sandboxes/:sandbox`, `PATCH /api/sandboxes/:sandbox`: admin-only in the service. The PUT is the upsert of a whole definition (D90; `scaffold sandbox apply` uses it), its body read with `strictBody`, so a missing body or an unknown key is VALIDATION, not a reset.
- `routes/briefings.ts`: a build agent's briefing (runner.md §5), `GET /api/briefings/:task?comments=N`, over `svc.services.briefings.get(svc.services, ...)`, for anyone signed in; the runner fetches it before starting a build agent and puts its `markdown` in the prompt.

Tasker features that span packages (folders, milestones, custom prompts, evidence, playbooks and process settings) are described once, in `packages/tasker-core/CLAUDE.md`, including their MCP tools, routes and web pieces.
