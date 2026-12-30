# platform-core: notes for agents

The layout of `@scaffold/platform-core`. Claude Code loads this file when you work in this package; the rules for the whole repo are in the root `CLAUDE.md`.

`packages/platform-core/src/` (`@scaffold/platform-core`, the shared layer every tool builds on; see [docs/suite/platform.md](docs/suite/platform.md)):

## `shared/`: cross-module pieces, one file each

- `errors.ts`: `ScaffoldError` with its code and recovery hint, `notFound`/`invalid`; `TaskerError` is an alias of the same class.
- `ids.ts`: one line per id prefix, Tasker's included, and the `IdGenerator`.
- `clock.ts`.
- `db.ts`: `Db<D>`, `asPlatformDb` (see **Database typing**).
- `permissions.ts`: `requireAdmin`; `requireOwnHuman`, which refuses agents and persona connections where a secret is managed: access tokens and the GitHub connection (D50).
- `env.ts`: `readEnv`.
- `secret-box.ts`: `SecretBox`, AES-256-GCM sealing of stored secrets under `SCAFFOLD_SECRET_KEY`, stored as text `v1.<iv>.<tag>.<ciphertext>` with the purpose as AAD and a `keyId` kept beside each value; first used by GitHub's connection (decisions.md D63).
- `unique-violation.ts`: `isUniqueViolation(error, constraint?)`, Postgres's 23505 read by shape, and `conflictOnDuplicate(insert, () => conflict, constraint)`, which turns the insert of a read-then-insert create into the CONFLICT the read throws when a concurrent create got there first.
- `dates.ts`, `json.ts`, `chunk.ts`, `sets.ts`, `zod-primitives.ts`.

## `entities/`: the platform's entities

Laid out like Tasker's (`*.table.ts`, `*.dto.ts`, shapes, repository and services where the entity has them, `index.ts`). `entities/index.ts` has one `export *` line per entity. They never import a module.

- `entities/actor/`: `ActorScope` (with the caller's `role`, `entities/actor/role.ts`), `ActorRepository`, `ActorService`.
- `entities/token/`: `TokenService` (with `TokenRepository`), `TokenAccessService` (the web app's token management, D50); `createCliToken`, a human token for the caller with their role or lower (D95).
- `entities/activity/`: `ActivityLogger`, `ActivityService`, `describeChanges`.
  - `ActivityService` resolves the task and space of an entry through the `ActivitySubjectResolver` port (`activity-subject-resolver.ts`), which Tasker implements (`TaskActivitySubjects` in `entities/task/task.extensions.ts`) and provides through `taskerModule.activitySubjects` in its `module.ts`.

### `entities/user/`, `entities/session/`: people who sign in (docs/suite/instance.md §2, D87)

- A user is a human actor with a row in `user_credentials` (`user.table.ts`: the scrypt hash with its salt and parameters, the role the user's sessions act with (D87 (6)), `disabled`).
- A user's actor stays human: `ActorService.registerAgent` and `TokenService` refuse to turn an id with a credential into an agent, and sessions refuse a credential whose actor isn't human.
- `password-hash.ts`: `hashPassword`/`verifyPassword` with `node:crypto` scrypt and `timingSafeEqual`, `checkPassword`'s length rule, a dummy hash so an unknown username takes as long as a wrong password.
- `UserRepository`.
- `UserService` (`svc.services.users`):
  - Admin-only create, list, disable, enable, reset password, and `restoreAdmin` (the host's `scaffold server reset-admin`: a new password, the admin role, enabled, created when missing, sessions ended, logged `admin_restored`).
  - `changePassword` for yourself; setting a password needs `requireOwnHuman`.
  - Disabling ends the user's sessions and revokes their tokens and their agents' tokens, found with `ActorRepository.agentsWorkingFor` and `principalOf`, one entry each.
- `sessions` (`session.table.ts`) stores the sha256 of the cookie's random `scs_` id (`session-secret.ts`), never the id.
- `SessionService` (`svc.services.sessions`):
  - `signIn`: null for a wrong password or unknown user alike; logs as the user through a logger for their scope.
  - `authenticate`: 30 days from last use, renewed at most once a minute, an expired row deleted; no activity.
  - `signOut`, `endSessions`.
- Sign-in throttling:
  - `sign-in-throttle.ts`: the policy. Per username (existing or not) after 5 attempts in a row that didn't succeed, and per client address after 20, each further one locks the key for twice as long, 5 s up to 15 minutes; a day without attempts forgets the streak; keys stored as sha256 by `signInThrottleKey`.
  - `sign-in-attempt.repository.ts`: the `sign_in_attempts` table (`platform/0005_sign_in_attempts`).
  - `signIn` takes `{ user_agent, ip }` and claims the attempt under both keys before looking the username up or checking the password: one transaction holding each key's row lock, refused with `RATE_LIMITED` (429, `details.retry_after`) while a key is locked, else counted, and the lock set as the threshold is reached, so parallel guesses can't get past it.
  - It clears the username's streak on success and the address's while it is at most its threshold, and logs `sign_in_locked` (as the caller, naming the user only when the username exists, or the address) when a failed attempt was a key's first lock in a streak.
- `Scaffold.authenticateSession` turns a cookie's id into a handle with the user's role.
- These tables are the first with Postgres types (`timestamptz` read as `Date`, typed `Timestamptz` in `user.table.ts`; `boolean`; `bytea`): their DTOs convert to ISO strings.

### `entities/cli-login/`: `scaffold login` through the browser, device-code style (instance.md §4, D97)

- `cli-login.table.ts`: `cli_logins` (`platform/0006_cli_logins`): the sha256 of the CLI's device code, the user code, the suggested label, the client's address and user agent, expiry, the decision with who made it and the role.
- `cli-login-code.ts`: codes, the 10-minute lifetime, the 2 s poll interval, the caps on waiting requests.
- `CliLoginRepository`.
- `CliLoginService` (`svc.services.cliLogins`):
  - `start` and `poll` run on the server's base handle and depend on no scope; start writes no activity, and is capped per address, for unknown addresses together and in all, counted and inserted under an advisory lock (RATE_LIMITED).
  - `get`, `approve` (role yours or lower) and `deny` are for a person on their own connection (`requireOwnHuman`) and log `cli_login_approved`/`cli_login_denied`.
  - No token is stored: the poll that collects an approval deletes the row and issues the token through `TokenService.createCliToken` in the approver's scope (`tokensFor` in `platform-services.ts`), refused if their account was disabled since.

## `db/`

- `db/schema.ts`: `PlatformDB`, the platform's tables (actors, api_tokens, activity, user_credentials, sessions, sign_in_attempts, cli_logins), one line each. Their table interfaces live in `entities/<entity>/*.table.ts`.
  - Actors, tokens and activity are still created by Tasker's historical migrations; users and sessions by the platform's own `platform/0004_users`, the sign-in throttle by `platform/0005_sign_in_attempts`, CLI logins by `platform/0006_cli_logins`.
- `db/connection.ts`: database URL handling (`postgres://` only, a `sqlite:` URL refused naming the importer, D86); opens the Postgres pool with the current-schema introspector.
- `db/migrate.ts`: the migrator: the union of every module's migrations in the `tasker_migrations` table.
- `db/table-exists.ts`: `tableExists`, which the migrator uses.
- `db/migrations/index.ts`: the platform's own migrations, named `platform/NNNN_name`.

## `scaffold/` (platform.md §3)

- `scaffold-module.ts`: the module contract, `ScaffoldModule`; its `linksWith(needs)` builds link resolvers that depend on the module's needs, which `withNeeds` uses in place of `links` (decisions.md D51).
- `with-needs.ts`: `withNeeds`.
- `root.ts`: `Root`, the shared handle: its displayable `location`, the resolved `database` config, clock and ids.
- `platform-services.ts`: the platform's per-scope services.
- `merge-services.ts`: `mergeServices`, merges each module's services; CONFLICT on a duplicate key.
- `offline-dialect.ts`: `OfflineDialect`, the Kysely dialect that never connects, for `Scaffold.open`'s up-front checks.
- `scaffold.ts`: `Scaffold`: `open({ modules })`, `as`, `actingAs`, `authenticate`, `authenticateSession`, merged `services`.

## `links/`: links between tools (platform.md §5)

- The `LinkResolver` contract a module implements for the URI schemes it owns, and `splitLink`.
- `LinkRegistry`, which `Scaffold.open` builds from every module's `links` and serves as `svc.services.links` (and as `platform.links` to a module's `createServices`): `parse`, batched `describe` and `normalize` (stable `task://tsk_...` to store, readable `task://TASKER-12` to show).
- `file://` and `https://` are accepted unchecked.

## Exports

- `index.ts`: the public exports, one line per unit.
- `@scaffold/platform-core/entities` (`entities/index.ts`) is exported on its own too, and `tasker-core/src/entities/index.ts` re-exports it.
- Two files are also exported on their own for browser bundles, which can't load the root's database code: `@scaffold/platform-core/errors` (`shared/errors.ts`) and `@scaffold/platform-core/links/split` (`links/parsed-link.ts`), which diagram-core's model and ops import so `applyOps` runs in the canvas (decisions.md D58).
- tasker-core re-exports what it exported before (`TaskerError`, `readEnv`, the actor/token/activity DTOs and shapes, ...), so adapters keep importing from `@scaffold/tasker-core`.

## Database typing

- `Db<D extends PlatformDB = PlatformDB>` is `Kysely<D>`.
- A module's `DB` extends `PlatformDB` and the module binds `Db` once (tasker-core's `shared/db.ts`: `type Db = PlatformDb<DB>`), so its files keep importing `Db` from there.
- Platform code takes the plain `Db`; a module hands it a handle or `trx` with `asPlatformDb(db)` (Kysely's `Transaction<DB>` isn't assignable to `Kysely<PlatformDB>`).
- The two platform methods modules call inside their own transactions, `ActivityLogger.log` and `ActorRepository.ensure`, take any `Db<D>` and call `asPlatformDb` themselves, so callers pass `trx` as it is (D22).

## Roles in full

The root `CLAUDE.md` has the rule; `requireAdmin` is `shared/permissions.ts`, roles `entities/actor/role.ts`.

- Every token is `admin` or `member` (decisions.md D48; `scaffold token create --role`); `Scaffold.open`/`as` (the server's host commands, tests) act as `admin`.
- An admin-only operation calls `requireAdmin(this.scope, "Doing X", "scaffold ...")` (platform-core) in its service method before it writes, which throws `FORBIDDEN` (HTTP 403, `scaffold-server/src/error-status.ts`).
- A session acts with its user's role (`user_credentials.role`, D87 (6)); a token keeps its own.
- Admin-only today (each one a `requireAdmin(` call in `packages/*/src`; keep this list in step with them):
  - Tokens for others and admin tokens: issuing a token for anyone (`TokenService.createToken`, `--issue`); an admin-role agent or CLI token; approving a CLI login at admin role; listing everyone's tokens (`--all`); revoking any token (`TokenService.revokeTokens`).
    - Not admin-only: members create agent and CLI tokens for themselves, list and revoke their own and their agents', and approve a CLI login at member role.
  - Users: create, list, disable, enable, reset password, `restoreAdmin`, ending someone else's sessions.
  - GitHub: the connection (connect, disconnect), setting and clearing a space's GitHub repo, reading the GitHub sync status (`scaffold github status`), the `metadata.pr` backfill.
  - Docs: deleting a doc for good (`DocService.delete`, `delete_doc`, D99).
    - Not admin-only: deleting a diagram a page owns that the page no longer embeds (docs.md §10.4); whoever may edit the page may.
  - Tasker: playbook set/reset, process settings, custom prompt set/delete, archiving/unarchiving spaces and custom fields, deleting statuses.
  - Runners: assigning and unassigning spaces to runners, removing runners, ending a lost runner's runs (D80), creating, editing and applying sandbox definitions (D83).
- Members act only as shared agent personas and their own; admins as any.
  - `actors.owner_id` is the connection that registered a persona, human or agent; a module's `sharedPersonas`, such as Tasker's built-in `planner` and `reviewer` in `BUILTIN_PERSONAS`, never have one.
  - An unowned agent that holds a token belongs to itself, and an agent token works for a human, sharing its personas, only when created `--for` them or with `createAgentToken` (D48 (5) and (6)).
- Only admins may turn a human row that has an access token into a persona.
