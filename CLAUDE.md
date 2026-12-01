# scaffold: notes for agents working in this repo

- npm workspaces monorepo, TypeScript, ESM (`"type": "module"`, NodeNext resolution, relative imports end in `.js`). Node 22+ required (machine has 26 via nvm-windows; global default may be older).
- Build: `npm run build` (core must build before mcp/server/web, since they consume `tasker-core/dist`). Test: `npm test` (vitest, in-memory SQLite by default). Against Postgres: `docker compose -f compose.test.yaml up -d --wait`, then `TASKER_TEST_DATABASE_URL=postgres://tasker:tasker@127.0.0.1:55432/tasker_test npm test` (one schema per test, see `tasker-core/test/db.ts`; several runs can share the database at once). Run both after storage or query changes.
- MCP smoke test: `TASKER_DATABASE_URL=sqlite:<tmp>.db node packages/tasker-mcp/scripts/smoke.mjs`.
- In the sandbox container (`SANDBOX=1`, see [docs/sandbox.md](docs/sandbox.md)) there is no Docker: Postgres is already running, so use `TASKER_TEST_DATABASE_URL=$SANDBOX_POSTGRES_URL npm test`. CI (`.github/workflows/ci.yml`) runs build, both test suites and the smoke test on every PR.

## Git, tasks and worktrees

- Repo: GitHub `iontechnian/scaffold` (private), base branch `main`. Tasks for this repo live in scaffold-tasker's `TASKER` space. The long-term panel-based UI ("Modular Interface") is planned in the `MI` space; its design notes are in `docs/modular-interface/` (read its README before touching an MI task).
- **Work on each task happens on its own branch in its own worktree**, never in the main checkout, which stays on `main`. Branch `<REF>-<slug>` (e.g. `TASKER-15-folders-between-space-and-list`), worktree `.worktrees/<REF>` (git-ignored). Follow [docs/task-workflow.md](docs/task-workflow.md) whether you're asked in chat ("do TASKER-15") or started as the `developer` agent (`/build-task TASKER-15`).
- A finished task goes to **review** with a PR, not to done. The person merges, and the task is closed after the merge. The one exception is the build loop inside the sandbox ([docs/build-loop.md](docs/build-loop.md), `/build-loop`), whose coordinator merges after CI and a review pass.
- The `scaffold-tasker` MCP server runs from the main checkout's `dist`, so it doesn't see a worktree's changes until they're merged and the main checkout is rebuilt.
- Small edits that aren't tied to a task (docs typos, tracker housekeeping) can still go through a short-lived branch and PR. Don't commit straight to `main` unless the person says so.

## Code layout: one file per unit, grouped by entity

The person's rule: **a file holds one thing** (one type family, service, migration, tool group, route group), and **files are grouped by entity, not by kind**. A new feature should mostly *add files*; edits to shared files should be one-line registrations. That keeps parallel PRs from conflicting.

`packages/tasker-core/src/`:
- `entities/<entity>/`: everything about one entity (activity, actor, checklist, comment, custom-field, dependency, list, overview, playbook, space, status, task, token, view):
  - `<entity>.table.ts`: the Kysely table interface (internal; not exported from the package).
  - `<entity>.dto.ts`: the API output types.
  - `<entity>.shapes.ts`: zod input shapes plus their inferred `*Input` types. Extra concerns get their own file (`task-claim.shapes.ts`, `field-values.shapes.ts`).
  - Small vocabulary files for enums/constants (`status-category.ts`, `priority.ts`, `comment-kind.ts`, ...).
  - `<entity>.service.ts`: the entity's behaviour, a class whose dependencies arrive through its constructor. Big entities split by concern (`task-query.service.ts`, `task-write.service.ts`, `task-claim.service.ts`).
  - `<entity>.repository.ts`: lookups other services reuse (`SpaceRepository.resolve`, `TaskRepository.resolveRow`, ...), with the current error hints. Stateless; every method takes the executor.
  - `<entity>.extensions.ts`: how the entity takes part in *another* entity's operations (see extension points below).
  - `index.ts`: the entity's public barrel (everything except tables).
  - An entity may import another entity's *types* or shapes. Cross-entity fields on a DTO are declared by the entity that owns them as a `*Part` interface (e.g. `ChecklistSummaryPart`) and composed into the DTO in one line (`TaskSummary extends TaskSummaryBase, ChecklistSummaryPart, FieldsSummaryPart`).
- `entities/index.ts`: one `export *` line per entity; `src/index.ts` re-exports it.
- `db/schema.ts`: only the `DB` interface, one line per table. `db/migrations/NNNN_name.ts`: one migration per file, registered in `db/migrations/index.ts`. `db/migrate.ts`: the migrator.
- `shared/`: cross-entity pieces (`errors.ts`, `ids.ts` with one line per id prefix and the `IdGenerator`, `clock.ts`, `db.ts`, `instance-scope.ts`, `zod-primitives.ts`, small helpers).
- `container.ts`: **the composition root.** `createServices(root, scope)` wires every repository, extension and service with plain constructor injection (no DI library, no decorators/reflection). `root` holds the database, its location, the `Clock` and the `IdGenerator`; `scope` (`ActorScope`) holds the acting actor and `via`. It runs once per scope (per HTTP request), so keep construction cheap: no I/O in constructors.
- `service.ts`: `TaskerService`, **a facade only**: `open`/`as`/`actingAs`/`authenticate` create a scope and expose `svc.services` (the container's services for that scope); the remaining methods are one-line delegations kept for the tests and as tasker-core's convenience API. No SQL or logic here. **Adapters don't call them:** MCP tools, resources, prompts, HTTP routes and the admin CLI call `svc.services.<entity>.<method>()` directly (e.g. `s.services.tasks.queryTasks(a)`, `c.get("svc").services.taskWrites.updateTask(...)`), so a new entity method needs no facade line. The service keys are the fields of `Services` in `container.ts` (`tasks` is the query service; writes are `taskWrites`, leases `claims`).

**Dependency injection rules.** Services depend on repositories, other services and shared collaborators (`ActivityLogger`, `Clock`, `IdGenerator`, `TaskHydrator`) only through their constructors. Don't import another entity's *service* at runtime; take it as a constructor parameter (type-only import) so the container stays the one place that knows the graph.

**Transactions: pass the executor.** Repository and helper methods take `db: Db` as their first argument, and services pass `trx` inside `this.db.transaction().execute(trx => ...)`. Chosen over transaction-bound child scopes because it's what the code already did, it keeps scopes cheap, and the SQLite rule (only `trx` inside a transaction) stays visible at each call.

**Extension points** (interfaces in `entities/task/task-extensions.ts` and `entities/space/space-extensions.ts`) let an entity add to another's behaviour without editing it: `TaskSummaryEnricher` (fields on task summaries), `TaskDetailEnricher` (fields on get_task), `TaskCreateHook`/`TaskUpdateHook` (inside create/update transactions), `TaskQueryExtension` (rewrite or filter query_tasks), `SpaceDtoPart` (fields on SpaceDTO). Implementations live in the contributing entity's `*.extensions.ts` and are registered in `container.ts`, one line each.

Adapters follow the same rule:
- `tasker-mcp/src/`: `server.ts` builds the server and registers each module on one line (in the order clients list them); `context.ts` has `run()` (persona resolution and error mapping), `serialize` and the annotation presets; `tools/<entity>.ts` exports `register<Entity>Tools(ctx)`; `resources/<name>.ts` and `prompts/<name>.ts` likewise. `instructions.ts` holds the server instructions as one document (it's prose agents read top to bottom, so it's edited as a whole).
- `tasker-server/src/`: `index.ts` keeps config, auth middleware, `/mcp` and static file serving; `routes/<entity>.ts` exports `register<Entity>Routes(app)`, all mounted by `routes/index.ts`; `routes/body.ts` validates JSON bodies against the shared shapes; `env.ts` types `c.get("svc")`.
- `tasker-web/src/`: `api/<entity>.ts` holds the REST calls per entity, combined into `api` by `api/index.ts` (with `client.ts` for fetch/auth and `types.ts` for the DTO re-exports). `styles/<area>.css` holds one area's styles; `styles.css` only `@import`s them **in cascade order** (later rules win ties, so order matters; that's why components don't import their own CSS). `App.tsx` handles sign-in; `Workspace.tsx` is the signed-in app, kept to layout and wiring: its state lives in `hooks/` (`useRoute` for the URL-hash route in `route.ts`, `useTasks`, `useSavedViews`, `useSearch`, `useLiveTick`) and its header and dialogs in `components/workspace/` (`TopBar`, `WorkspaceDialogs`). A component with several pieces gets a folder of them next to it: `components/task-drawer/` (`TaskFields`, `TaskConversation`, editors) and `components/space-settings/` (`SpaceForm`, `StatusRow`, `NewStatus`, `DeleteStatusDialog`). Keep a component file under about 150 lines; split along those lines when it grows past that.

**Adding an entity:** create `entities/<name>/` with its table, dto, shapes, repository/service and `index.ts`; add a line to `entities/index.ts`, `db/schema.ts` and `shared/ids.ts`; add `db/migrations/NNNN_<name>.ts` plus its line in the registry; construct its service in `container.ts` (and register any extensions there) so it's reachable as `svc.services.<name>` (no facade line needed; add one to `service.ts` only if the tests want the shorthand); for agents, add `tasker-mcp/src/tools/<name>.ts` and register it in `server.ts`; for the web UI, add `tasker-server/src/routes/<name>.ts` and register it in `routes/index.ts`, then `tasker-web/src/api/<name>.ts` (one line in `api/index.ts`) and, for new styles, `styles/<name>.css` (one `@import`).

## scaffold-tasker design rules

- **All behaviour lives in the entity services** (`tasker-core/src/entities/*/*.service.ts`), wired in `container.ts`; `TaskerService` (`service.ts`) is only a facade over them. MCP tools and HTTP routes are thin adapters that call `svc.services.<entity>` directly; don't put logic in them.
- **Input schemas live in each entity's `*.shapes.ts`** (see the layout above) as zod raw shapes, shared by MCP (`registerTool`) and HTTP (`z.object(shape)`). Every field gets a `.describe()` because those descriptions are what agents read.
- **Storage must stay dialect-neutral** (SQLite today, Postgres later): text/integer columns only, ISO timestamps as text, JSON as text, use `lower()` for case-insensitive matching, no SQLite-only SQL. Add schema changes as a new file in `db/migrations/` (registered in its `index.ts`); never edit an existing migration.
- Inside `db.transaction().execute(trx => ...)` use only `trx`: calling `this.db` there deadlocks the SQLite dialect. Repositories and helpers take a `db` param for this reason.
- Every mutation must write an activity entry via the injected `ActivityLogger` (`this.activity.log(db, ...)`) with a human-readable `summary`.
- Errors are `TaskerError(code, message, hint)`; the hint must tell the caller how to recover (valid values, which tool to call).
- API DTOs are snake_case end to end.
- MCP tools are defined once, in `tasker-mcp/src/tools/` and registered by `createMcpServer(svc)` in `server.ts`; stdio (`index.ts`) and HTTP (`tasker-server` `/mcp`, stateless, one server per request) both use it.
- Auth (`TASKER_AUTH=token`, the Docker default): the server's auth middleware resolves the bearer token via `svc.authenticate()` and puts a per-request service in `c.get("svc")`. Routes must use that, never the base `svc`. Token admin (`createToken`/`revokeTokens`) is CLI-only (`tasker-admin`); don't expose it over HTTP/MCP without adding an admin role.
- Docker: `compose.yaml` (SQLite) + `compose.postgres.yaml` overlay; image built from `packages/tasker-server/Dockerfile` with the repo root as context.
- Identity: every MCP tool takes an optional `actor` (from `actingAsShape`), resolved via `svc.actingAs()` in the MCP `run()` wrapper. Personas must be registered agents; `via` records the real connection. New tools must go through `run()` so this keeps working.
