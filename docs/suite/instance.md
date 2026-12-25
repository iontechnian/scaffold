# One instance: Postgres, sign-in and the `scaffold` CLI

**Status: mostly built** (2026-12). Steps 1 to 8 of §6 are done (PLAT-14 to PLAT-21), and so are browser approval for `scaffold login` (PLAT-22) and the CLI token screen (PLAT-26). Open: step 9, `scaffold sandbox up ...` (RUN-10, PR open), and the *later* items PLAT-23 (asset reads without signed URLs), PLAT-24 (native column types) and RUN-13 (the sandbox daemon). The current layout is in `packages/scaffold-server/CLAUDE.md` and `packages/scaffold-cli/CLAUDE.md`; this note keeps the design and its reasons and isn't updated per task, so where it and the code disagree, the code and the package notes are right.

scaffold has grown two of several things: two database dialects (SQLite and Postgres), two auth modes (`SCAFFOLD_AUTH=none` and `token`), two MCP transports (stdio and `/mcp`), and an admin CLI (`scaffold-admin`) that opens the database itself and skips auth. Each pair doubles what a change has to handle and test, and the modes don't mix: today the sandbox needs a second server in token mode on the same database because the everyday loopback server, in `none` mode, ignores tokens (sandbox.md, step 1).

This note makes scaffold **one independent process with one way in**: Postgres only, always authenticated (people sign in to the web app, everything else uses tokens), MCP over HTTP only, and one `scaffold` CLI that talks to an instance over HTTP and provisions sandboxes. Decisions: D86 to D89 (the person's, 2026-12-19). Tasks: the `PLAT` space (§6).

## 1. Postgres only (D86, settles Q10)

- **One dialect.** `SCAFFOLD_DATABASE_URL` takes `postgres://...` only; a `sqlite:` URL fails at startup with a hint pointing to the importer below. `better-sqlite3`, `sqlite-busy.ts`, `sqlite-migration-lock.ts` and the SQLite branch of `connection.ts` go. The per-dialect index branches (D28) keep only their Postgres side.
- **Old migrations.** "Never edit an existing migration" still holds for what a migration does on Postgres. The one exception, in the switch task only: deleting SQLite-only branches from existing migrations, since those never run again.
- **The storage rule changes.** "Dialect-neutral, text and integer columns only" becomes "Postgres". New migrations may use `jsonb`, `timestamptz`, `boolean`, `citext` or `ILIKE`, partial indexes, `ON CONFLICT` and so on. Existing columns move to native types gradually, each in its own migration with a task, not in the switch.
- **Running an instance.** `compose.yaml` becomes the server plus Postgres (today's `compose.postgres.yaml` overlay merges into it). `SCAFFOLD_DATA_DIR` (Docs' blob store) can no longer default to "beside the SQLite file": it defaults to `~/.scaffold/data` outside Docker and `/data` inside it.
- **Tests.** The unit suites lose in-memory SQLite. The first task starts with a spike of **PGlite** (Postgres compiled to WASM, in-process, through a Kysely dialect) as the default test database, so `npm test` stays zero-setup and keeps its speed. If the spike fails (missing features, too slow, an immature dialect), every suite runs on the Docker Postgres from `compose.test.yaml` with one schema per test, as the Postgres run does today; CI and the sandbox already have one. PGlite is for tests only, never an instance's database.
- **Existing data.** `scaffold server import-sqlite <file>` (§4) copies every table from a SQLite database into an empty, migrated Postgres one, in a transaction. It refuses a target that already has data, compares row counts per table and prints them, and copies the blob store when given `--data-dir`. It is the one place that still loads `better-sqlite3`, as an optional dependency imported only by that command. It is removed once the person's own tracker has moved across.

## 2. Always authenticated: people sign in, everything else uses tokens (D87)

- **No modes.** `SCAFFOLD_AUTH`, `SCAFFOLD_USER`, the loopback default, `X-Tasker-Actor` and the base handle acting as whoever runs the server all go. Every request to `/api` or `/mcp` is authenticated, except the two narrow exceptions that exist today (the one-time upload PUT, and signed content reads, D41).
- **Users.** A user is a human actor with a credential: migration `platform/<n>_users` adds `user_credentials` (actor id, scrypt hash with its parameters, disabled flag, timestamps) and `sessions` (the hash of a random id, actor, created, expires, last seen, user agent). Passwords are hashed with `node:crypto`'s scrypt, so there's no new dependency. The role stays on the credential that acts: a session takes the user's role, which moves to `user_credentials.role`, and a token keeps its own (D48).
- **Web sign-in.** `POST /api/session` (username and password) sets an httpOnly cookie (`Secure` when the request came over HTTPS, `SameSite=Lax`), and `DELETE /api/session` signs out. A session lasts 30 days from its last use. Failed sign-ins are throttled per username and per client address (PLAT-25): after 5 failures in a row for a username (20 for an address) each further failure locks it for twice as long, 5 s up to 15 minutes, and a locked attempt gets 429 with `Retry-After`, the same whether or not the username exists. Attempts are counted before the password is checked, so parallel guesses don't get past the threshold. A success clears the username's streak, and the address's while it is under its threshold; a lockout is logged. The client address is the socket's peer, or the rightmost untrusted `X-Forwarded-For` entry when the peer is in `SCAFFOLD_TRUSTED_PROXIES` (addresses or CIDR ranges); any other private or loopback peer (usually a shared gateway, such as Docker's port forwarding) counts no address, so typos from everyone behind it can't lock everyone out. The web app shows a sign-in page instead of the old "paste a token" prompt and keeps no token in localStorage (PLAT-17: it removes one an older version stored, unread); Sign out and Change password sit beside Tokens in the sidebar's foot, and admins have a Users screen. The token screen (D50) stays and is where people make tokens for their agents.
- **CSRF.** A request authenticated by the cookie that changes anything must carry `X-Scaffold-Request: 1` (the web client sends it on every call), and its `Origin`, when present, must match the server's. Bearer requests don't need either. Behind a reverse proxy that rewrites `Host` (nginx's default), the server learns its public origin from `SCAFFOLD_PUBLIC_URL` or `X-Forwarded-Host`/`X-Forwarded-Proto` (PLAT-16).
- **The middleware** (`scaffold-server/src/auth.ts`) checks, in order: a bearer token (a token that is invalid or revoked is a 401 even if a cookie is present, so a mistake never falls through to another identity), then a session cookie, then a 401. Agents, personas, `via` and `actingAs` are unchanged.
- **Users are managed by admins** over HTTP and the CLI: `scaffold user create | list | disable | enable | reset-password`. Disabling a user ends their sessions and revokes their tokens and their agents' tokens, and logs each one. People change their own password in the web app. There's no self sign-up and no email.
- **The first admin** is made by `scaffold server init` on the database's host (§4). There's no first-run web page that the first visitor could claim.
- **Signed content URLs** (D41) exist because `<img>` can't send a bearer token. With a cookie it can, so the web app may stop signing URLs. That's a follow-up, not part of this change.

## 3. MCP over HTTP only (D88)

scaffold is meant to run as its own process, so agents reach it the way every other client does.

- `scaffold-server/src/mcp-stdio.ts`, `mcp-stdio-startup.ts`, the `scaffold-mcp` bin, `npm run mcp`, `stdioMcpModules` and docs-mcp's `docsMcpStdio` go. So does **`upload_file`**: it read the agent's disk through a server on the same machine. Agents upload with `request_upload` and the PUT, which needs no `SCAFFOLD_PUBLIC_URL` now that every agent reaches the server over HTTP.
- **Client config**: `.mcp.json` uses `{ "type": "http", "url": "http://127.0.0.1:4317/mcp", "headers": { "Authorization": "Bearer ${SCAFFOLD_TOKEN}" } }`, with an agent token. `SCAFFOLD_ACTOR` goes: the token says who the agent is, and the `actor` parameter still picks a persona. The token screen's ready-to-paste config (D50 (5)) already has this shape.
- `SCAFFOLD_MCP_MODULES` stays and applies to `/mcp`. The MCP smoke test drives HTTP only.

## 4. One `scaffold` CLI (D89, amends D69 (1))

A new package, `scaffold-cli`, with a single bin, `scaffold`. It installs on its own on any machine (`npm i -g @scaffold/cli`), because it depends only on an HTTP client and the DTO types. It replaces `scaffold-admin` (kept as an alias that prints a notice for a while, as `tasker-admin` was) and the planned `scaffold-sandbox` (RUN-10).

**Instance commands, over HTTP with a token.** These make up most of the CLI.

- `scaffold login <url>` stores a profile (URL and token) in `~/.scaffold/cli.json`, readable by its owner only. `--profile <name>` and `SCAFFOLD_URL`/`SCAFFOLD_TOKEN` choose or override it. On a terminal it opens the browser, where the signed-in person approves a new CLI token, which the CLI collects with a short-lived device code (PLAT-22, D97: no local port, and the token never passes through the page or an agent); `--token` (or a stdin that isn't a terminal) asks for a token pasted from the token screen instead, as the first version did (D95).
- `scaffold user ...`, `scaffold token create | list | revoke`, `scaffold runner list | assign | remove`, `scaffold run list | end`, `scaffold sandbox list | show | apply` (definitions; `apply --file <def>.json` is `PUT /api/sandboxes/:sandbox`, D90), `scaffold prompt ...`, `scaffold playbook ...`, `scaffold settings ...`, `scaffold github ...`: one command group per `scaffold-admin` group today, each calling HTTP routes. A group whose operations have no route yet gets its routes in the same task. Admin-only operations are checked by the server (`requireAdmin`), so the CLI isn't a backdoor any more.
- Output is a short table by default and the DTO itself with `--json`.

**Host commands, beside the database.** These are only what can't go through HTTP: things that come before any user exists, or that touch the database itself. They read `SCAFFOLD_DATABASE_URL` and need no token.

- `scaffold server init` (migrate, then create the first admin and print a token for the CLI), `scaffold server start`, `scaffold server migrate`, `scaffold server import-sqlite <file>` (§1), and `scaffold server reset-admin <user>` to break the glass.
- They live in scaffold-server (they need the core packages). `scaffold server ...` runs scaffold-server's bin when it is installed, and otherwise says how to get it, so the CLI's own install stays small.

**Sandbox commands, on the host that runs Docker.** This is RUN-10's launcher, folded in.

- `scaffold sandbox up | down | status | logs | update <name>`: fetch the definition (D83) with the profile's token, build the container and volumes, inject the secrets held on this host, issue the runner's token (`POST /api/tokens`: an agent token for the signed-in person, D48 (5), D50; scoped to the runner's spaces once RUN-11 lands), and start the runner. They sit beside `scaffold sandbox apply --file <def>.json` (D90), which stores a definition or makes the stored one match the file; `update <name>` may call `apply` first, so a changed file and its rebuild are one step.
- `scaffold sandbox daemon` is RUN-13: it polls the instance for requested actions, so a sandbox can be started from the web UI.
- D69's reason still holds: the server never gets Docker access. The CLI does the Docker work on the host, with connections going outward (D70).

## 5. What else changes

- **CLAUDE.md**: the storage rule (Postgres, D86), the auth bullet (no `SCAFFOLD_AUTH`, D87), the MCP bullet (HTTP only, D88), `scaffold-admin` mentions (D89), the build order (`scaffold-cli`), the smoke test and test commands. Each task updates the lines it changes.
- **README**: install and run (compose with Postgres, `scaffold server init`, `scaffold login`), the MCP client setup, and the env table (`SCAFFOLD_AUTH`, `SCAFFOLD_USER` and `SCAFFOLD_ACTOR` removed; `SCAFFOLD_DATA_DIR`'s default).
- **docs/sandbox.md**: the second server goes away; the sandbox uses the everyday instance with its own agent token.
- **docs/task-workflow.md**, `scripts/task/check.mjs`: scratch databases are Postgres schemas (or PGlite), not `sqlite:` files. The suite's one-test-per-schema helper becomes the only path.
- **CI, Dockerfile, compose**: the SQLite test job goes; the image no longer carries `better-sqlite3` (except through the importer's optional dependency until it is removed).

## 6. Order and tasks

Postgres comes first, so the users and sessions tables are written once, for one dialect.

| Step | Task | Depends on | Ref, status |
| --- | --- | --- | --- |
| 1 | PGlite spike, then Postgres only: drop the SQLite adapter and branches, tests on PGlite (or Docker Postgres), compose and CI | | PLAT-14, done |
| 2 | `scaffold server import-sqlite`, and moving the person's tracker across | 1 | PLAT-15, done |
| 3 | Users, credentials and sessions; `POST/DELETE /api/session`; the middleware's cookie path and CSRF check | 1 | PLAT-16, done |
| 4 | Web: sign-in page, sign-out, change password; the client drops its stored token | 3 | PLAT-17, done |
| 5 | MCP over HTTP only: remove stdio and `upload_file`, update `.mcp.json`, the smoke test and docs | 3 | PLAT-18, done |
| 6 | `scaffold-cli`: profiles, `login`, the HTTP client, `token` and `user` groups; `scaffold server init | start | migrate | reset-admin` | 3 | PLAT-19, done |
| 7 | The remaining `scaffold-admin` groups moved to the CLI over HTTP (prompts, playbooks, settings, GitHub, runners, runs, sandbox definitions), with their missing routes | 6 | PLAT-20, done |
| 8 | Remove `none` mode and `scaffold-admin` (alias only); sandbox.md without the second server | 4, 5, 7 | PLAT-21, done |
| 9 | `scaffold sandbox up | down | status | logs | update` (replaces RUN-10) | 6 | RUN-10, PR open |
| later | Browser approval for `scaffold login`; the web app without signed content URLs; `scaffold sandbox daemon` (RUN-13); native column types | | PLAT-22 done; PLAT-23, PLAT-24, RUN-13 open |

## 7. Open points (both settled)

- **The PGlite spike: settled by PLAT-14** (step 1), which chose the fallback: every suite runs on the Docker Postgres from `compose.test.yaml` (or `SCAFFOLD_TEST_DATABASE_URL`, or the sandbox's), one schema per test. PGlite migrated everything, but a clone of a migrated instance (275 ms) was only about twice as fast as a fresh Postgres schema (540 ms), far from in-memory SQLite (35 ms), and it can't be shared with child processes or serve several connections, which the CLI, migration and race tests need. The numbers are in PLAT-14's decision comment.
- **`TASKER_*` fallbacks** (D18): **settled by PLAT-21** (step 8), the person's answer: since this is a breaking release anyway (no SQLite, no stdio), the old env names are no longer read. `readEnv` reads `SCAFFOLD_NAME` and then `SCAFFOLD_DEFAULT_NAME` only, and the server only names any `TASKER_*` variable still set at startup (`scaffold-server/src/startup-notices.ts`). This ends D18's fallback.
