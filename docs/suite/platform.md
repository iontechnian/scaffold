# Platform

The shared layer every tool builds on. Today all of it lives inside `tasker-core`, `tasker-mcp` and `scaffold-server`. It moves out before the second tool exists, because Docs needs the same actors, tokens, activity log and server, and splitting later would mean untangling two tools instead of one. This is a target, not a description of code that exists; tasks in the **PLAT** space build it and may revise it (record revisions in [decisions.md](decisions.md)).

## 1. What moves, what stays

Platform gets everything a second tool would otherwise copy.

| Today | Becomes |
| --- | --- |
| `tasker-core/src/shared/` (errors, ids, clock, db, dates, json, chunk, sets, zod-primitives, env) | `platform-core/src/shared/` (done in PLAT-1; `instance-scope.ts` stays in Tasker) |
| `tasker-core/src/entities/actor/`, `token/`, `activity/` | `platform-core/src/entities/...` (done in PLAT-2; `ActivityService` reaches tasks and spaces through the `ActivitySubjectResolver` port, which Tasker implements) |
| `tasker-core/src/db/migrate.ts` | `platform-core/src/db/migrate.ts`, composing every module's migrations |
| `Root` (in `container.ts`) and `ActorScope` | `platform-core` |
| The scope handling in `TaskerService` (`open`, `as`, `actingAs`, `authenticate`) | `Scaffold` in `platform-core`. `TaskerService` stays as a thin facade for the tests |
| `tasker-mcp/src/context.ts` (`run()`, persona resolution, error mapping, `serialize`, annotation presets) | `platform-mcp` |
| `scaffold-server/src/index.ts` (config, auth middleware, `/mcp`, static files) | stays in the server package (renamed from `tasker-server` in PLAT-8), which now composes modules |

Tasker keeps spaces, statuses, lists, tasks and everything task-shaped, including Evidence.

`TaskerError` becomes `ScaffoldError` in platform-core, with `TaskerError` kept as an alias export so existing code and tests don't churn. Error codes and the rule that a hint must tell the caller how to recover are unchanged.

## 2. Packages

```
packages/
  platform-core/   @scaffold/platform-core   shared helpers, actor/token/activity entities, migrator,
                                             module contract, link registry, Scaffold (open, scopes, authenticate)
  platform-mcp/    @scaffold/platform-mcp    run(), serialize, annotations, createMcpServer(scaffold, modules)
  tasker-core/     depends on platform-core; exports `taskerModule`
  tasker-mcp/      depends on platform-mcp; exports `taskerMcp` (tools, resources, prompts, instructions section)
  docs-core/       new, see docs.md
  docs-mcp/        new
  diagram-core/    new, see diagram.md
  diagram-web/     new React library: the canvas viewer and editor
  scaffold-server/ the one server; composes every module (renamed from tasker-server, D18)
  scaffold-web/    the one web app: Tasks, Docs and diagrams (renamed from tasker-web, D18)
```

### Database typing (PLAT-1)

Each module's database interface extends platform-core's `PlatformDB` (`actors`, `api_tokens`, `activity`), and `Db` is generic over it:

```ts
// platform-core
export interface PlatformDB { actors: ActorsTable; api_tokens: ApiTokensTable; activity: ActivityTable }
export type Db<D extends PlatformDB = PlatformDB> = Kysely<D>;
export function asPlatformDb<D extends PlatformDB>(db: Db<D>): Db;   // same object, fewer tables

// tasker-core
export interface DB extends PlatformDB { spaces: SpacesTable; tasks: TasksTable; ... }
export type Db = PlatformDb<DB>;   // shared/db.ts, what Tasker's files import
```

- A module binds `Db` to its own `DB` once, in its `shared/db.ts`, so its repositories and services see every table they use, platform's included (Tasker joins `actors` and writes `activity`).
- Platform code (PLAT-2's actor, token and activity repositories) takes the plain `Db`, i.e. `Kysely<PlatformDB>`, and never sees module tables.
- A `Kysely<DB>` is assignable to `Kysely<PlatformDB>`, but Kysely's `Transaction<DB>` isn't, so a module hands its `db` or `trx` to platform code through `asPlatformDb(...)`. It's a cast with no runtime effect, kept in one named function so the reason lives in one place.
- When one connection serves several modules, its type is the intersection of the modules' `DB`s; each module still only sees its own `Db`.
- Chosen over making platform repositories generic (`<D extends PlatformDB>(db: Db<D>)`), because Kysely's query types over an unresolved generic table map are hard to work with, and over typing everything as one suite-wide `DB` in platform-core, which would make platform depend on every module's tables.

The table interfaces for `PlatformDB` moved to `platform-core/src/entities/{actor,token,activity}/*.table.ts` in PLAT-1; the rest of those entities followed in PLAT-2.

Exception (PLAT-2, D22): `ActivityLogger.log` and `ActorRepository.ensure`, which modules call inside their own transactions (Tasker does so in about 25 places), take any `Db<D>` and call `asPlatformDb` on it themselves as their first step. The generic is only on the parameter; the queries still run on the plain `Db`, so the problem above with generic table maps doesn't arise, and module code passes `trx` as it is.

Diagram's MCP tools live in `docs-mcp` or a `diagram-mcp` package (Q3). The workspaces order in the root `package.json` becomes: platform-core, platform-mcp, each tool's core, each tool's mcp, diagram-web, then the server and the web app.

The repo's code layout rules from `CLAUDE.md` apply inside every new package: one file per unit, grouped by entity, a `container.ts` composition root, services taking their dependencies through constructors, `*.shapes.ts` with `.describe()` on every field, snake_case DTOs, dialect-neutral SQL, and an activity entry for every mutation.

## 3. The module contract

A module is how a tool plugs into the platform. It is a plain object, with no classes or decorators:

```ts
interface ScaffoldModule<S, Needs = {}> {
  name: string;                                // "tasker", "docs", "diagram"
  migrations: Record<string, Migration>;       // see §4
  links?: LinkResolver[];                      // the URI schemes it owns, see §5
  createServices(root: Root, scope: ActorScope, needs: Needs): S;
}
```

`Scaffold.open({ modules })` opens the database, runs every module's migrations, and builds a per-scope `services` object that merges each module's services under its own keys: `svc.services.tasks`, `svc.services.taskWrites`, `svc.services.docs`, `svc.services.assets`, `svc.services.diagrams`. Platform services (`actors`, `tokens`, `activity`) sit alongside them. Keys must not collide, and `open` throws if two modules use the same key.

**Cross-module dependencies go through small interfaces ("ports") declared by the module that needs them.** Evidence needs to check that an asset exists and get its metadata, so tasker-core declares:

```ts
interface AssetPort {
  describe(db: Db, uris: string[]): Promise<Map<string, AssetInfo | null>>;
}
```

and receives an implementation through `needs`. docs-core implements it. The server's composition is the only place that knows both modules, just as `container.ts` is the only place that knows the service graph inside one module. Tasker never imports docs-core at runtime, and its tests pass an in-memory fake.

The same mechanism carries extension points across modules. Docs contributes a `TaskDetailEnricher` that adds `attachments` to `get_task`. It is implemented in docs-core against tasker-core's exported extension interface (a type-only import), and the composition passes it in through Tasker's `needs.detailEnrichers`. Tasker's own enrichers keep their one-line registrations in its `container.ts`.

Every module's `createServices` runs once per scope (per HTTP request), so the "no I/O in constructors, keep it cheap" rule now covers all modules together.

## 4. Migrations

One database, one migration table (`tasker_migrations`, kept for existing databases), and one migrator that takes the union of every module's migrations.

- **Existing names never change.** Tasker's `0001_initial` to `0008_custom_fields` keep their names and stay in tasker-core, including the ones that created `actors`, `api_tokens` and `activity`. Renaming them would make Kysely report the database as corrupted.
- **New migrations are prefixed by module**: `platform/0001_activity_subject`, `docs/0001_collections`, `tasker/0009_evidence`. The prefix keeps names unique across modules and makes ownership readable in the table. Tasker's own new migrations use the `tasker/` prefix from now on, and its registry comment says so.
- The migrator already runs with `allowUnorderedMigrations: true`, so modules add migrations independently. A migration may only depend on tables from its own module or from platform.
- Platform's tables are created by Tasker's historical migrations, so **the tasker module is always loaded** for now. A module set without Tasker is not supported (Q2).

## 5. Links between tools

Tools refer to each other's objects with URIs. They are stored as text, shown to agents as they are, and rendered as links in the web UI.

| URI | Owner | Example |
| --- | --- | --- |
| `task://REF` | tasker | `task://TASKER-12` (already used for MCP resources) |
| `space://KEY` | tasker | `space://TASKER` |
| `doc://collection/slug` | docs | `doc://arch/system-overview` |
| `doc://collection/slug#heading-slug` | docs | one section of a markdown page |
| `asset://id` | docs | `asset://ast_1m7...` |
| `doc://collection/slug#node=id` | diagram | one node of a diagram (`#edge=id` for an arrow) |
| `file://path#Lstart-Lend` | none | a path in the project's repository, relative to its root; the line range is optional |
| `https://...` | none | any web link, such as a PR |

Platform keeps a **link registry**. Each module registers a `LinkResolver` for its schemes with two methods: `parse(uri)` checks that the URI is well formed, and `describe(db, uris)` says whether each one exists and gives its title and kind. Any module can validate or label a link without importing the module that owns it. `file://` and `https://` are accepted without checking.

`describe` is batched, one call per list of links, because evidence, attachments and diagrams show many links at once.

The web app maps each scheme to a route in one table: `task://` opens the task drawer, `doc://` opens the doc, `asset://` the asset's content URL.

## 6. Activity for things that aren't tasks

The activity table has `task_id` and `space_id`. Docs and diagrams need their own subjects. Migration `platform/0001_activity_subject` adds a nullable `subject` column holding the subject's URI. `ActivityEntry` gains `subject?: string`. Tasker keeps filling `task_id` and `space_id`, and also sets `subject` on new entries. `get_activity` gains a `subject` filter: an exact URI, or a prefix such as `doc://arch/` for a whole collection. The web activity feed shows entries from every module.

The rule that every mutation writes an activity entry with a human-readable summary applies to all modules. An upload logs one entry when the asset becomes available, not one per HTTP request.

## 7. MCP

**One MCP server carries every module's tools.** Agents work across tools (attach a doc to a task, add evidence with screenshots, link a diagram node to a task), and one endpoint means one connection and one identity.

`platform-mcp` exports `createMcpServer(scaffold, mcpModules)`. Each tool's mcp package exports an `McpModule`: its `register*(ctx)` functions in the order clients should list them, its resources and prompts, and an **instructions section**. The server instructions become a short platform preamble (identity, personas, links, errors) followed by each module's section. `tasker-mcp/src/instructions.ts` splits into the preamble, which moves to platform-mcp, and Tasker's section. Each section is still edited as a whole.

Tool names stay unprefixed and specific: `create_doc`, `get_doc`, `request_upload`, `add_evidence`, `edit_diagram`. The tool count grows to around 35, which is fine for one server. Every tool keeps going through `run()` so `actor` personas keep working.

stdio (`tasker-mcp/src/index.ts`) and HTTP (`/mcp`) both use `createMcpServer`, as today.

## 8. Server and web app

The server becomes the one server. It opens `Scaffold` with every module, keeps config and auth exactly as today, and mounts each module's routes from `routes/index.ts`, one line per module. Routes still use `c.get("svc")`. Env vars use the `SCAFFOLD_` prefix, with the old `TASKER_` names still read as a fallback (D18). New ones only get the new prefix (`SCAFFOLD_DATA_DIR`, `SCAFFOLD_MAX_UPLOAD_MB`).

The web app gains top-level sections (Tasks, Docs) in its sidebar. New screens follow the web layout rules in `CLAUDE.md`: `api/<entity>.ts`, `styles/<area>.css` imported in cascade order, and components under about 150 lines with a folder of pieces. When the Modular Interface arrives, each tool contributes commands (`DOC`, `DIAGRAM`, `ASSET`) instead of routes. Nothing here should make that harder.

## 9. Testing

- Each module's tests run against in-memory SQLite and, after storage changes, Postgres (`compose.test.yaml`), as today.
- A platform test opens `Scaffold` with all modules and checks that migrations apply both on an empty database and on a database created by the current release (a fixture), that service keys don't collide, and that links resolve across modules.
- The MCP smoke test (`packages/tasker-mcp/scripts/smoke.mjs`) keeps working unchanged after the split, as proof nothing regressed, and grows a section per tool.
