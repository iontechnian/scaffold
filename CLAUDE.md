# scaffold: notes for agents

## Build and test

- npm workspaces monorepo, TypeScript, ESM (`"type": "module"`, NodeNext, relative imports end in `.js`). Node 22+ (26 via nvm-windows here; the global default may be older).
- `npm run build` builds the workspaces in the root `package.json` order (storybook last, only a `typecheck`). Tests and typechecks import other packages' built `dist`: build on a fresh clone and after editing a package another imports.
- A new package goes into that order, the Dockerfile's `COPY` lines and CI in one PR, and declares:
  - `"@typescript/native": "npm:typescript@^7.0.2"` (`tsc`) and `"typescript": "npm:@typescript/typescript6@^6.0.2"`;
  - `"test": "vitest run --config ../../vitest.config.mjs"` (why: `packages/storybook/CLAUDE.md`).
- `npm test`: vitest on Postgres (D86, no SQLite). The database is `SCAFFOLD_TEST_DATABASE_URL`, else `SANDBOX_POSTGRES_URL`, else `compose.test.yaml`'s (`docker compose -f compose.test.yaml up -d --wait`).
- One schema per test (`tasker-core/test/db.ts`: `testDatabaseUrl()` in a test or `beforeEach`, `freshDatabase()` elsewhere); package runs take turns on one server through an advisory lock (`scripts/test/test-run-lock.mjs`, D92).
- The root `vitest.config.mjs` gives tests and hooks 30 s (don't add per-test limits for Postgres load) and points `SCAFFOLD_DATA_DIR` at a temp dir.
- Smoke test, on an empty scratch schema: `SCAFFOLD_DATABASE_URL=postgres://.../db?options=-c%20search_path%3D<schema> node packages/tasker-mcp/scripts/smoke.mjs` (runs `scaffold-server/dist/index.js`, drives `/mcp` with an agent token).
- `node scripts/task/check.mjs` (from a worktree): build, typecheck, tests (starting `compose.test.yaml` if no database URL is set) and smoke test on its own schema, briefly; `--quick` (runner build agents', D91): only the changed packages, no smoke test.
- `start.mjs` and `ship.mjs` beside it set up and hand over a task's worktree ([docs/task-workflow.md](docs/task-workflow.md)); their tests: `node --test scripts/task/test/`.
- The sandbox (`SANDBOX=1`, [docs/sandbox.md](docs/sandbox.md)) has no Docker; Postgres is at `SANDBOX_POSTGRES_URL`. CI (`.github/workflows/ci.yml`) runs all of the above on every PR.

## Git, tasks and worktrees

- Repo `iontechnian/scaffold` (private), base `main`. Tasks are in Tasker (`scaffold` MCP server), a space per area; read its description (`get_overview`) and design note first (`docs/suite/README.md` for the suite):
  - `SCAFF` ("Tasks to improve Scaffold"): new general work on the repo, unless it clearly belongs to an area below.
  - `TASKER`: Tasker itself (agent experience, web UI, data model); its *Evidence* list is built (`docs/suite/evidence.md`).
  - Built: `PLAT` (`docs/suite/platform.md`, `docs/suite/instance.md`), `DOCS` (`docs/suite/docs.md`), `DIAG` (`docs/suite/diagram.md`), `GH` (`docs/suite/github.md`).
  - In progress: `RUN` (runners and sandboxes, replacing the build loop's coordinator; phase 1 built): `docs/suite/runner.md`.
  - Long-term, not in active development: `MI` (the panel-based "Modular Interface"): read `docs/modular-interface/` README first.
- **Each task gets its own branch and worktree**, never the main checkout (it stays on `main`): branch `<REF>-<slug>`, worktree `.worktrees/<REF>` (git-ignored). Follow [docs/task-workflow.md](docs/task-workflow.md), in chat or as the `developer` agent (`/build-task TASKER-15`).
- A finished task goes to **review** with a PR, not done; the person merges, then it's closed. Except in the sandbox's build loop ([docs/build-loop.md](docs/build-loop.md), `/build-loop`), whose coordinator merges after CI and a review.
- The `scaffold` MCP server runs from the main checkout's `dist`: a worktree's changes show only once merged and rebuilt there.
- **CLAUDE.md files:** agents may edit the root's or a package's when their task changes what it describes, in the task's PR (the person allowed it on 2026-12-02; no further approval).
  - A package's layout goes in its own file, a bullet per file or unit; the root keeps only cross-package rules and stays short (it's in every turn's context).
- Small edits without a task (typos, housekeeping) still go through a short-lived branch and PR; never commit to `main` unless the person says so.

## Code layout: one file per unit, grouped by entity

- The person's rule: **a file holds one thing** (a type family, service, migration, tool group, route group), **grouped by entity, not by kind**. A feature mostly *adds files*; shared files get one-line registrations, so parallel PRs don't conflict.
- In every module (tasker-core, docs-core, diagram-core, github-core, runner-core):
  - **Dependency injection:** services get repositories, other services and collaborators (`ActivityLogger`, `Clock`, `IdGenerator`, `TaskHydrator`) only through their constructors; another entity's *service* is a constructor parameter (type-only import), never a runtime import, so the container alone knows the graph.
  - **Transactions, pass the executor:** repository and helper methods take `db: Db` first; inside `this.db.transaction().execute(trx => ...)` pass only `trx` (`this.db` is another pooled connection, outside the transaction, and can wait on its locks).
- Each package's layout is in its `packages/<pkg>/CLAUDE.md`, loaded when you work there; read another's when your task reaches it.
  - Roles in full: platform-core's. Auth in full, host commands: scaffold-server's. UI change steps: scaffold-web's. Features spanning packages (folders, milestones, custom prompts, evidence, playbooks, process settings): tasker-core's.

## Design rules

- **All behaviour lives in the entity services** (`tasker-core/src/entities/*/*.service.ts`, wired in `container.ts`; `TaskerService`, `service.ts`, is a facade). MCP tools and HTTP routes are thin adapters calling `svc.services.<entity>`.
- **Input schemas** are zod raw shapes in each entity's `*.shapes.ts`, shared by MCP (`registerTool`) and HTTP (`z.object(shape)`); every field gets a `.describe()`, which agents read.
- **Storage is Postgres** (D86, settling Q10): `SCAFFOLD_DATABASE_URL` takes `postgres://` only. New migrations may use Postgres types and features (`jsonb`, `timestamptz`, `boolean`, `citext`, `ILIKE`, partial indexes, `ON CONFLICT`, ...).
  - Existing text/integer columns (ISO timestamps, JSON as text) each move to a native type in their own migration and task, never as a side effect.
  - Schema changes are a new file in `db/migrations/`, registered in its `index.ts`; never edit an existing migration (the one exception was deleting the SQLite branches, D86 (3)).
- Every mutation logs an activity entry (`this.activity.log(db, ...)`, the injected `ActivityLogger`) with a readable `summary`. These write none:
  - github-core: a cached PR's title, review decision or checks changing on GitHub (D65 (4)); `github_repo_sync` bookkeeping (D66 (8)); the PR automation's `acted_state` (D67 (6)). Every other PR cache and link change is logged, sync's included.
  - runner-core: a runner's heartbeat (D77 (1)). platform-core: the CLI starting and polling a browser sign-in (D97 (6); the approval and its token are logged).
  - Bookkeeping: a token's `last_used_at`, a session's sliding renewal.
- Errors are `ScaffoldError(code, message, hint)` (platform-core's `shared/errors.ts`; `TaskerError` is an alias); the hint tells the caller how to recover (valid values, which tool to call).
- A create that checks a unique key then inserts wraps the insert in `conflictOnDuplicate` (naming the constraint), so a concurrent create gets the CONFLICT and hint; or use `insert ... on conflict do nothing` and report the row not inserted.
- API DTOs are snake_case end to end.
- One MCP server, `scaffold` (`SCAFFOLD_SERVER_INFO`, D40), over HTTP only (D88). Tools are defined once, in each module's mcp package (`tasker-mcp/src/tools/`, ...), listed in its `McpModule` (`module.ts`), composed by platform-mcp's `createMcpServer`.
  - `/mcp` is stateless (a server per request, bound to the caller's token) and serves `modules.ts`'s modules, narrowed by `SCAFFOLD_MCP_MODULES` (all when unset; `tasker` required; a module without an MCP part may be named and serves nothing).
- Identity: every MCP tool takes an optional `actor` (`actingAsShape`), resolved by `svc.actingAs()` in `run()`, which new tools must go through; personas are registered agents, `via` records the real connection.
- Auth is always on (D87; details in scaffold-server's **Auth in full**): routes use the per-request service `c.get("svc")`, never the base `svc`, which only authenticates (a bearer token first, then the session cookie on `/api`, else 401).
  - The few requests served on the base handle (upload PUT, signed asset reads, sign-in, the CLI's browser sign-in exchange, D97) are listed in `scaffold-server/src/auth.ts`; keep them that narrow.
  - Tokens, users and passwords (`/api/users`, `/api/session`) and the GitHub connection's token are over HTTP and the CLI, never MCP (D50, D63, D87).
- Roles (D48): every token is `admin` or `member`; `Scaffold.open`/`as` (host commands, tests) act as `admin`; a session acts with its user's role (`user_credentials.role`, D87 (6)), a token with its own. Members act only as shared agent personas and their own.
  - An admin-only operation calls `requireAdmin(this.scope, "Doing X", "scaffold ...")` in its service method before it writes (`FORBIDDEN`, 403). The full list, kept in step with those calls, is platform-core's **Roles**.
- Env vars are `SCAFFOLD_*`, read only with `readEnv("NAME")` (`platform-core/src/shared/env.ts`), which falls back to `SCAFFOLD_DEFAULT_NAME` (deployment defaults, e.g. the Docker image's `ENV`); name them in errors with `envName("NAME")`.
  - Never read `process.env.SCAFFOLD_*` directly (except the Dockerfile's commented `HEALTHCHECK`); scaffold-cli has its own tested copy (`src/env.ts`). Old `TASKER_NAME`s aren't read; the server names those still set (`scaffold-server/src/startup-notices.ts`).
- Docker: `compose.yaml` (server plus Postgres); image from `packages/scaffold-server/Dockerfile`, repo root as context.
