# scaffold: notes for agents working in this repo

- npm workspaces monorepo, TypeScript, ESM (`"type": "module"`, NodeNext resolution, relative imports end in `.js`). Node 22+ required (machine has 26 via nvm-windows; global default may be older).
- Build: `npm run build` (core must build before mcp/server/web, since they consume `tasker-core/dist`). Test: `npm test` (vitest, in-memory SQLite by default). Against Postgres: `docker compose -f compose.test.yaml up -d --wait`, then `TASKER_TEST_DATABASE_URL=postgres://tasker:tasker@127.0.0.1:55432/tasker_test npm test` (one schema per test, see `tasker-core/test/db.ts`; several runs can share the database at once). Run both after storage or query changes.
- MCP smoke test: `TASKER_DATABASE_URL=sqlite:<tmp>.db node packages/tasker-mcp/scripts/smoke.mjs`.

## Git, tasks and worktrees

- Repo: GitHub `iontechnian/scaffold` (private), base branch `main`. Tasks for this repo live in scaffold-tasker's `TASKER` space.
- **Work on each task happens on its own branch in its own worktree**, never in the main checkout, which stays on `main`. Branch `<REF>-<slug>` (e.g. `TASKER-15-folders-between-space-and-list`), worktree `.worktrees/<REF>` (git-ignored). Follow [docs/task-workflow.md](docs/task-workflow.md) whether you're asked in chat ("do TASKER-15") or started as the `developer` agent (`/build-task TASKER-15`).
- A finished task goes to **review** with a PR, not to done. The person merges, and the task is closed after the merge.
- The `scaffold-tasker` MCP server runs from the main checkout's `dist`, so it doesn't see a worktree's changes until they're merged and the main checkout is rebuilt.
- Small edits that aren't tied to a task (docs typos, tracker housekeeping) can still go through a short-lived branch and PR. Don't commit straight to `main` unless the person says so.

## scaffold-tasker design rules

- **All behaviour lives in `TaskerService`** (`packages/tasker-core/src/service.ts`). MCP tools and HTTP routes are thin adapters; don't put logic in them.
- **Input schemas live in `tasker-core/src/types.ts`** as zod raw shapes, shared by MCP (`registerTool`) and HTTP (`z.object(shape)`). Every field gets a `.describe()` because those descriptions are what agents read.
- **Storage must stay dialect-neutral** (SQLite today, Postgres later): text/integer columns only, ISO timestamps as text, JSON as text, use `lower()` for case-insensitive matching, no SQLite-only SQL. Add schema changes as a new entry in `db/migrations.ts`; never edit an existing migration.
- Inside `db.transaction().execute(trx => ...)` use only `trx`: calling `this.db` there deadlocks the SQLite dialect. Helpers take a `db` param for this reason.
- Every mutation must write an activity entry via `log()` with a human-readable `summary`.
- Errors are `TaskerError(code, message, hint)`; the hint must tell the caller how to recover (valid values, which tool to call).
- API DTOs are snake_case end to end.
- MCP tools are defined once in `tasker-mcp/src/server.ts` (`createMcpServer(svc)`); stdio (`index.ts`) and HTTP (`tasker-server` `/mcp`, stateless, one server per request) both use it.
- Auth (`TASKER_AUTH=token`, the Docker default): the server's auth middleware resolves the bearer token via `svc.authenticate()` and puts a per-request service in `c.get("svc")`. Routes must use that, never the base `svc`. Token admin (`createToken`/`revokeTokens`) is CLI-only (`tasker-admin`); don't expose it over HTTP/MCP without adding an admin role.
- Docker: `compose.yaml` (SQLite) + `compose.postgres.yaml` overlay; image built from `packages/tasker-server/Dockerfile` with the repo root as context.
- Identity: every MCP tool takes an optional `actor` (from `actingAsShape`), resolved via `svc.actingAs()` in the MCP `run()` wrapper. Personas must be registered agents; `via` records the real connection. New tools must go through `run()` so this keeps working.
