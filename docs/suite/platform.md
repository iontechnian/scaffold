# Platform

**Status: built** (PLAT-1 to PLAT-8, 2026-12). The current layout is in `packages/platform-core/CLAUDE.md`, `packages/platform-mcp/CLAUDE.md` and `packages/scaffold-server/CLAUDE.md`; this note keeps the design and its reasons and isn't updated per task, so where it and the code disagree, the code and the package notes are right. Later changes to the shared layer (Postgres only, sign-in, MCP over HTTP only, no `TASKER_*` fallback) are in [instance.md](instance.md).

The shared layer every tool builds on. Today all of it lives inside `tasker-core`, `tasker-mcp` and `scaffold-server`. It moves out before the second tool exists, because Docs needs the same actors, tokens, activity log and server, and splitting later would mean untangling two tools instead of one. Tasks in the **PLAT** space built it, recording their revisions in [decisions.md](decisions.md).

## 1. What moves, what stays

Platform gets everything a second tool would otherwise copy.

| Today | Becomes |
| --- | --- |
| `tasker-core/src/shared/` (errors, ids, clock, db, dates, json, chunk, sets, zod-primitives, env) | `platform-core/src/shared/` (done in PLAT-1; `instance-scope.ts` stays in Tasker) |
| `tasker-core/src/entities/actor/`, `token/`, `activity/` | `platform-core/src/entities/...` (done in PLAT-2; `ActivityService` reaches tasks and spaces through the `ActivitySubjectResolver` port, which Tasker implements) |
| `tasker-core/src/db/migrate.ts` and `connection.ts` | `platform-core/src/db/migrate.ts` (composing every module's migrations) and `connection.ts` (done in PLAT-3) |
| `Root` (in `container.ts`) and `ActorScope` | `platform-core` (`ActorScope` in PLAT-2, `Root` in PLAT-3) |
| The scope handling in `TaskerService` (`open`, `as`, `actingAs`, `authenticate`) | `Scaffold` in `platform-core` (done in PLAT-3). `TaskerService` stays as a thin facade for the tests |
| `tasker-mcp/src/context.ts` (`run()`, persona resolution, error mapping, `serialize`, annotation presets) | `platform-mcp` (done in PLAT-6) |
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

Diagram's MCP tools live in their own `diagram-mcp` package (Q3, decided in D51). The workspaces order in the root `package.json` becomes: platform-core, platform-mcp, each tool's core, each tool's mcp, diagram-web, then the server and the web app.

The repo's code layout rules from `CLAUDE.md` apply inside every new package: one file per unit, grouped by entity, a `container.ts` composition root, services taking their dependencies through constructors, `*.shapes.ts` with `.describe()` on every field, snake_case DTOs, dialect-neutral SQL, and an activity entry for every mutation.

## 3. The module contract

A module is how a tool plugs into the platform. It is a plain object, with no classes or decorators (`platform-core/src/scaffold/scaffold-module.ts`, built in PLAT-3):

```ts
interface ScaffoldModule<S extends object, Needs extends object = {}> {
  name: string;                                // "tasker", "docs", "diagram"
  migrations: Record<string, Migration>;       // see §4
  links?: readonly LinkResolver[];             // resolvers for the URI schemes it owns, see §5
  activitySubjects?: (root: Root<any>) => ActivitySubjectResolver;   // task and space filters and labels; Tasker only
  sharedPersonas?: readonly string[];          // persona ids its own features use for everyone; never owned (D48)
  createServices: (root: Root<any>, scope: ActorScope, needs: Needs, platform: PlatformServices) => S;
}
```

`Scaffold.open({ modules, databaseUrl?, actor, register? })` opens the database (`SCAFFOLD_DATABASE_URL`, or the old `TASKER_DATABASE_URL`, as before), runs the platform's and every module's migrations, and builds a per-scope `services` object that merges each module's services under its own keys: `svc.services.tasks`, `svc.services.taskWrites`, `svc.services.docs`, `svc.services.assets`, `svc.services.diagrams`. Platform services (`actors`, `tokens`, `activity`) sit alongside them. Keys must not collide: `open` builds the first scope before migrating and throws a `CONFLICT` if two modules, or a module and the platform, use the same key. It also throws a `CONFLICT` if a module appears twice or is named `platform` (reserved), and a `VALIDATION` error if a migration name doesn't carry its own module's prefix (§4). Since every name carries its module's prefix, a migration name defined by two modules always has the wrong prefix in one of them, so it is that `VALIDATION` error that reports it. With `register` left on, it throws a `VALIDATION` error with a hint if no loaded module created the `actors` table. The handle has `as`, `actingAs`, `authenticate` and `close`, like `TaskerService` had; `services` is typed as the platform's services plus every module's.

Details settled in PLAT-3 (decisions.md D24):

- **`root`** is the same for every module: one handle, its location, the resolved database config (`database`, added in DOCS-3 so Docs can put its files next to a SQLite file; it may hold a password, so only `location` is ever shown), the clock and the id generator. A module that needs its own root-level objects builds them once per `root` (Docs' `docsRoot`, keyed on the root object, decisions.md D34). Its `db` is typed loosely (`Root<any>`) because it holds every module's tables; a module views it through its own `DB` (tasker-core: `type Root = PlatformRoot<DB>`).
- **`platform`** is a fourth argument to `createServices`: the scope's platform services, so a module's services can depend on them (Tasker's overview lists actors, its task detail reads activity) without building second copies. A module still constructs its own `ActivityLogger` and `ActorRepository`, which are stateless and cheap.
- **`activitySubjects`** is how `ActivityService` (built by the platform) gets its `ActivitySubjectResolver` port (D22): the module that labels activity with tasks and spaces provides it, once per `open`. At most one module may for now; with none, task and space filters on `get_activity` fail with a hint. Other modules' entries are found through the `subject` URI column instead (§6, PLAT-4).
- **`sharedPersonas`** (TASKER-11, D48) are agent persona ids the module's own features ask every user's agents to act as (Tasker's built-in prompts: `planner`, `reviewer`). Registering one never records an owner, and any caller may act as it.
- **`needs`** are supplied by the composition with `withNeeds(module, needs)`, which returns a module that needs nothing more. `Scaffold.open` accepts only such modules: one whose `Needs` has a required field can't be passed bare (a compile error, because `createServices` is a property, so its parameter is checked strictly). A module whose needs are all optional, like Tasker today, can be passed as it is.

tasker-core exports `taskerModule` (`src/module.ts`), and `TaskerService.open(opts)` is `Scaffold.open({ ...opts, modules: [taskerModule] })` wrapped in the facade.

**Cross-module dependencies go through small interfaces ("ports") declared by the module that needs them.** Evidence needs to check that an asset exists and get its metadata, so tasker-core declares:

```ts
interface AssetPort {
  describe(db: Db, uris: string[]): Promise<Map<string, AssetInfo | null>>;
}
```

and receives an implementation through `needs`. docs-core implements it. The server's composition is the only place that knows both modules, just as `container.ts` is the only place that knows the service graph inside one module. Tasker never imports docs-core at runtime, and its tests pass an in-memory fake.

The same mechanism carries extension points across modules. Docs contributes a `TaskDetailEnricher` that adds `attachments` to `get_task`. It is implemented in docs-core to match tasker-core's exported extension interface (structurally, see below), and the composition passes it in through Tasker's `needs.detailEnrichers`. Tasker's own enrichers keep their one-line registrations in its `container.ts`.

Every module's `createServices` runs once per scope (per HTTP request), so the "no I/O in constructors, keep it cheap" rule now covers all modules together.

Built in DOCS-7 (decisions.md D38): Tasker's `Needs` are `TaskerNeeds` (`tasker-core/src/needs.ts`: `detailEnrichers` and `summaryEnrichers`, all optional, appended after Tasker's own), and Docs' attachment enrichers match those interfaces structurally rather than by a type import, so docs-core still depends on platform-core only; Tasker declares the fields they fill (`TaskAttachment`). The server's `modules.ts` wires them with `withNeeds`, which is where the compiler checks that they fit. The other direction works the same way: Docs declares `SubjectActivityPort` in its needs (where to place an attach entry in the subject's history) and tasker-core's `TaskActivityColumns` implements it. The `AssetPort` above was built in TASKER-37 (D44) as `TaskerNeeds.assets` (`tasker-core/src/entities/evidence/asset.port.ts`), implemented by docs-core's `DocsAssetPort`.

## 4. Migrations

One database, one migration table (`tasker_migrations`, kept for existing databases), and one migrator (`platform-core/src/db/migrate.ts`) that takes the union of the platform's own migrations (`platform-core/src/db/migrations/index.ts`; so far `platform/0001_activity_subject`) and every module's, refusing a name defined twice. It runs them in passes (decisions.md D25), because Kysely's Migrator would otherwise run them alphabetically: first the historical unprefixed names (Tasker's, which create the platform's tables), then `platform/...`, then each module's in load order. Every pass also lists as no-ops the applied names of modules that aren't loaded (and those of its other passes), so a process that loads fewer modules than the database has seen (a test opening one module's set on a database another set migrated; once, the stdio MCP server next to the full HTTP server, gone since D88) opens it without Kysely reporting those migrations as missing. An applied name of a loaded module (or of the platform) that this build doesn't define, or an unknown unprefixed name, means a newer build has migrated the database: opening throws a `CONFLICT` `ScaffoldError` ("this build is older than the database"; update and rebuild) rather than run on a schema it doesn't know. Names are prefixed with their module's name (`tasker/0009_...`); only Tasker's historical `0001_initial` to `0008_custom_fields` are unprefixed, and anything else is refused. Processes starting together on one database are safe: each pass takes a migration lock (a Postgres advisory lock), reads the applied names just before it, and retries when another process recorded more names in between. A pass with nothing pending is skipped without taking the lock, and each pass runs in one transaction, so a failing migration leaves nothing of its pass behind (passes before it stay applied; D29). (The SQLite variant of this lock went with SQLite, D86.)

- **Existing names never change.** Tasker's `0001_initial` to `0008_custom_fields` keep their names and stay in tasker-core, including the ones that created `actors`, `api_tokens` and `activity`. Renaming them would make Kysely report the database as corrupted.
- **New migrations are prefixed by module**: `platform/0001_activity_subject`, `docs/0001_collections`, `tasker/0009_evidence`. The prefix keeps names unique across modules and makes ownership readable in the table. Tasker's own new migrations use the `tasker/` prefix from now on, and its registry comment says so.
- **A migration runs inside its pass's transaction** (D29), which it receives as `db`. So it can't call `db.transaction()`. Change a table in place (`ALTER TABLE ... ADD / RENAME / DROP COLUMN`, `ALTER COLUMN ... TYPE`) or add a new one rather than dropping and re-creating it: on Postgres a `DROP TABLE` that other tables reference fails without `CASCADE`, and with it drops their foreign keys. (The `PRAGMA foreign_keys` and table-rebuild warnings that stood here applied only to SQLite, removed by D86.)
- The migrator runs with `allowUnorderedMigrations: true`, so modules add migrations independently. A migration may only depend on tables from its own module or from platform; the pass order above guarantees platform's have run first.
- Platform's tables are created by Tasker's historical migrations, so **the tasker module is always loaded** for now. A module set without Tasker is not supported, and platform has no baseline migration (D23, settling Q2).

## 5. Links between tools

Tools refer to each other's objects with URIs. They are stored as text, shown to agents as they are, and rendered as links in the web UI.

| URI | Owner | Example |
| --- | --- | --- |
| `task://REF` | tasker | `task://TASKER-12` (already used for MCP resources) |
| `space://KEY` | tasker | `space://TASKER` |
| `doc://collection/` | docs | `doc://arch/` (a collection) |
| `doc://collection/slug` | docs | `doc://arch/system-overview` (stored as `doc://arch/doc_...`, D35) |
| `doc://collection/slug#heading-slug` | docs | one section of a markdown page |
| `asset://id` | docs | `asset://ast_1m7...` |
| `doc://collection/slug#node=id` | diagram | one node of a diagram (`#edge=id` for an arrow) |
| `file://path#Lstart-Lend` | none | a path in the project's repository, relative to its root; the line range is optional |
| `https://...` | none | any web link, such as a PR |

Platform keeps a **link registry**. Each module registers a `LinkResolver` for its schemes with two methods: `parse(uri)` checks that the URI is well formed, and `describe(db, uris)` says whether each one exists and gives its title and kind. Any module can validate or label a link without importing the module that owns it. `file://` and `https://` are accepted without checking.

`describe` is batched, one call per list of links, because evidence, attachments and diagrams show many links at once.

Built in PLAT-5 (decisions.md D27), in `platform-core/src/links/`:

- A module lists its resolvers in `links` on its `ScaffoldModule`. A `LinkResolver` has `schemes`, `parse(uri)` (returns the parts from `splitLink`: scheme, target, fragment; throws `VALIDATION` with the expected form as hint) and `describe(db, links)`, called once per scheme with every link of that scheme in the batch, returning a `LinkTarget` (`kind`, `title`, `stable`, `readable`, and optionally `parent`, the stable link of the object it sits in, and `archived`; decisions.md D59) for each link whose object exists. Tasker's are `TaskLinkResolver` (`task://REF` or `task://tsk_...`), `SpaceLinkResolver` (`space://KEY` or `space://spc_...`) and `FolderLinkResolver` (`folder://KEY/Folder name` or `folder://fol_...`, with the folder's space as `parent`), one query each.
- `Scaffold.open` builds one `LinkRegistry` per open from every module's resolvers. A scheme claimed twice, or one of the unchecked schemes claimed by a module, is a `CONFLICT` before the database is opened. It is served as `svc.services.links` (the key `links` is the platform's) and passed to each module's `createServices` as `platform.links`, so a module's services take it as a constructor dependency.
- `links.parse(uri)` checks the shape and the scheme; an unknown scheme fails with a hint listing the known ones. `links.describe(uris, db?)` returns a `LinkDescription` per URI (`uri`, `scheme`, `checked`, `exists`, `kind`, `title`, `stable`, `readable`, plus `parent` and `archived` when the resolver gives them), parsing every link before reading anything. `links.normalize(uris, "stable" | "readable", db?)` maps each URI to one form. Pass `trx` as `db` inside a transaction; otherwise the root handle is used.
- Store the **stable** form (`task://tsk_...`, `space://spc_...`), which survives what the readable form doesn't; show the **readable** one (`task://TASKER-12`), which is what agents type. Normalizing a link to a missing object fails with `NOT_FOUND` for `stable` and returns the link as given for `readable`, so a dangling stored link still displays. `file://` and `https://` links are their own stable and readable form, with `checked: false` and `exists: null`.

The web app maps each scheme to a route in one table: `task://` opens the task drawer, `doc://` opens the doc (at its section, with `#heading`), `asset://` the asset in Docs' file viewer (its content URL is signed by the server, decisions.md D41).

## 6. Activity for things that aren't tasks

The activity table has `task_id` and `space_id`. Docs and diagrams need their own subjects. Migration `platform/0001_activity_subject` (PLAT-4) adds a nullable `subject` column holding the subject's URI, and the activity DTO returns it as `subject` (null on older rows). `ActivityEntry` gains `subject?: string`; an entry without one gets its logger's default. Tasker keeps filling `task_id` and `space_id`, and its logger's default (`taskerActivitySubject`) sets `subject` from them on new entries: `task://tsk_...`, else `space://spc_...`, by id so it survives moves and key changes. `get_activity` (MCP, and `GET /api/activity?subject=`) gains a `subject` filter: an exact URI, or a prefix ending in `/`, such as `doc://arch/` for a whole collection or `task://` for every task. Matching is case-sensitive on both dialects and served by the `activity_subject_idx` index, the one place where the schema differs by dialect (decisions.md D28). An exact subject is normalized to its stable form through the link registry first, so `task://WEB-12` or `space://WEB` becomes the id form (a missing object is NOT_FOUND unless entries are stored under the URI as given; schemes no loaded module resolves match as given; fragments and uppercase schemes are refused, prefixes included). A prefix built from an object's readable form (`task://WEB-12/`) is refused with a hint naming the exact form and the bare scheme prefix, since it could never match. The logger checks an explicit `subject` the same way before storing it, and stores a link to an existing object of a loaded module's scheme in its stable form, so what is logged is what the filter finds (PLAT-10). Each object's history stays under one form: a link to an object that no longer exists is accepted only under the URI its earlier entries are stored under, so a module logs a deletion under the object's stable URI (or before removing its row), and an explicit subject must be logged on the mutation's transaction, where a refusal rolls the mutation back (decisions.md D32). On MCP the actor filter is `by_actor`, since every tool's `actor` picks the persona to act as. `space://KEY` matches only entries about the space itself; the `space` filter covers everything in it. The HTTP route validates its query against the same shape as the tool. Since this migration alters a platform table, opening a database that lacks the platform's tables with a module set that doesn't create them (no Tasker) is refused with a hint; for a new SQLite file that is decided before the file is created, so none is left behind (a 0-byte file counts as new). The web activity feed shows entries from every module.

The rule that every mutation writes an activity entry with a human-readable summary applies to all modules. An upload logs one entry when the asset becomes available, not one per HTTP request.

## 7. MCP

**One MCP server carries every module's tools.** Agents work across tools (attach a doc to a task, add evidence with screenshots, link a diagram node to a task), and one endpoint means one connection and one identity.

`platform-mcp` exports `createMcpServer(scaffold, mcpModules)`. Each tool's mcp package exports an `McpModule`: its `register*(ctx)` functions in the order clients should list them, its resources and prompts, and an **instructions section**. The server instructions become a short platform preamble (identity, personas, links, errors) followed by each module's section. `tasker-mcp/src/instructions.ts` splits into the preamble, which moves to platform-mcp, and Tasker's section. Each section is still edited as a whole.

Tool names stay unprefixed and specific: `create_doc`, `get_doc`, `request_upload`, `add_evidence`, `edit_diagram`. The tool count grows to around 35, which is fine for one server. Every tool keeps going through `run()` so `actor` personas keep working.

MCP is over HTTP only (PLAT-18, D88, [instance.md §3](instance.md#3-mcp-over-http-only-d88)): the server's `/mcp` uses `createMcpServer` with every module, under one name, `scaffold` (DOCS-11, D40), one server per request, bound to the caller's token. The stdio server that DOCS-11 built (below) is gone, and with it `upload_file` and `SCAFFOLD_ACTOR`.

Built in PLAT-6 (decisions.md D26):

- `createMcpServer(scaffold, modules, info?)` takes any `McpHandle<S>` (`services` plus `actingAs`), so a `Scaffold` and tasker-core's `TaskerService` both fit. It registers every module's tools, then every module's resources, then every module's prompts, each in module order; a tool name used twice makes the MCP SDK throw. It refuses a module name given twice, and a module list without `tasker` (the preamble names Tasker's tools; D23). Empty sections are left out of the instructions. `info` is the name and version clients see (default `SCAFFOLD_SERVER_INFO`, `scaffold` 0.3.0 since DOCS-11; `scaffold` 0.1.0 before).
- `McpModule<S>` is `{ name, instructions, tools, resources?, prompts?, latePrompts? }`, the lists holding `(ctx: McpContext<S>) => void` registrations (`void | Promise<void>` since TASKER-21, and `createMcpServer` is async; `latePrompts`, registered after every module's `prompts`, hold prompts named by data; D47). tasker-mcp exports `taskerMcp` (`module.ts`); its `context.ts` binds `McpContext` to Tasker's `Services`, so its tool files didn't change.
- The preamble is two paragraphs of the old text, moved unchanged: *Identity* (actor personas, register_agent) and the one on get_activity's cursor and error hints. Every other paragraph is Tasker's section, in its old order. The composed text therefore has the same paragraphs, word for word, with those two first; `tasker-mcp/test/server.test.ts` checks this against a frozen copy of the text from before the split. No sentence about links yet: it arrives with the link registry (PLAT-5).
- tasker-mcp's `createMcpServer(svc)` stays as a wrapper (`taskerMcp` alone), now used only by tests; until DOCS-11 it was its stdio entry point's server, under the old name (the server's `/mcp` used it too until PLAT-7 composed modules there). The `register_agent` and `get_activity` tools stay in tasker-mcp for now, although they call platform services.

Built in DOCS-11 (decisions.md D40):

- **One server, `scaffold`, on both transports** (until PLAT-18 removed stdio, D88). scaffold-server's `mcp-stdio.ts` (bin `scaffold-mcp`, `npm run mcp`; `.mcp.json` points at it) opens `openServer` with every module and serves `createMcpServer(svc, modules, mcpServerInfo)` over stdio; tasker-mcp's Tasker-only stdio entry point is gone. A module with stdio-only tools gives its stdio variant as `mcpStdio` in `serverModules` (Docs: `docsMcpStdio`, which adds `upload_file`).
- **Module filter.** `SCAFFOLD_MCP_MODULES` (comma-separated module names; unset serves every module) picks the modules whose tools, resources, prompts and instruction sections `/mcp` exposes (stdio too, until PLAT-18), through `servedMcpModules()` in `modules.ts` and platform-mcp's `selectMcpModules`. The preamble is always sent and `tasker` must be listed (D23). Every module stays loaded in `Scaffold`; only the MCP surface is filtered. An unknown name, or a list without `tasker`, stops the server at startup with the valid modules. A loaded module without an MCP part (Diagram, until diagram-mcp) may be named and serves nothing (D51).

## 8. Server and web app

The server becomes the one server. It opens `Scaffold` with every module, keeps config and auth exactly as today, and mounts each module's routes from `routes/index.ts`, one line per module. Routes still use `c.get("svc")`. Env vars use the `SCAFFOLD_` prefix, with the old `TASKER_` names still read as a fallback (D18). New ones only get the new prefix (`SCAFFOLD_DATA_DIR`, `SCAFFOLD_MAX_UPLOAD_MB`).

Built in PLAT-7 (decisions.md D30):

- `scaffold-server/src/modules.ts` is the composition: `serverModules` holds one line per module, `{ core, mcp }` (the core module with its needs supplied by `withNeeds`, and its `McpModule`). `openServer` opens `Scaffold` with every core module; the HTTP server and the host commands (`scaffold server init`, `migrate`, `reset-admin`, `import-sqlite`) use it; the `scaffold` CLI's other groups go over HTTP (D89), and `scaffold-admin` is only an alias of that CLI (PLAT-21). `/mcp` is platform-mcp's `createMcpServer` with every MCP module (named `scaffold` since DOCS-11).
- `routes/index.ts` mounts one route group per module (`registerPlatformRoutes`, `registerTaskerRoutes`); each group lists its entity route files.
- Adding a module to the server: one line in `serverModules`, a `routes/<module>.ts` group and its line in `routes/index.ts`.

The web app gains top-level sections in its sidebar: `scaffold-web/src/sections.ts` lists them, one line per tool, each with the route views it owns (Docs had one until SCAFF-6 put collections in their spaces' trees, decisions.md D60; with a single section no tabs show). Links open in the app through one table, `src/links.ts`, mapping each scheme to a route (`task://` opens the task drawer, `space://KEY` the board; Docs adds `doc://` and `asset://`), and markdown rendering (`src/markdown-links.ts`) turns those URIs into links. New screens follow the web layout rules in `CLAUDE.md`: `api/<entity>.ts`, `styles/<area>.css` imported in cascade order, and components under about 150 lines with a folder of pieces. When the Modular Interface arrives, each tool contributes commands (`DOC`, `DIAGRAM`, `ASSET`) instead of routes. Nothing here should make that harder.

## 9. Testing

- Each module's tests run on Postgres (D86, [instance.md §1](instance.md#1-postgres-only-d86-settles-q10)): the Docker Postgres from `compose.test.yaml` (or `SCAFFOLD_TEST_DATABASE_URL`, or the sandbox's), one schema per test; the PGlite spike in PLAT-14 kept it.
- A platform test opens `Scaffold` with all modules and checks that migrations apply both on an empty database and on a database created by the current release (a fixture), that service keys don't collide, and that links resolve across modules. Since PLAT-3: `platform-core/test/scaffold.test.ts` checks the contract with fake modules (composed migrations, merged services, collisions, `withNeeds`), and `tasker-core/test/scaffold.test.ts` opens every module (its `allModules` list) on an empty database and on a fixture built in the test by running Tasker's migrations the way the release did and inserting rows (D24), on both dialects. Since PLAT-5: `platform-core/test/links.test.ts` checks the registry with fake resolvers, and `tasker-core/test/links.test.ts` resolves `task://` and `space://` links through a fake module that only sees `platform.links`, counting queries (one per scheme per `describe`), on both dialects. Since PLAT-7: `scaffold-server/test/modules.test.ts` opens the server's own composition (`src/modules.ts`) and checks every module's services, links across them, and that the composed /mcp serves exactly what tasker-mcp's `createMcpServer` served (D30); since DOCS-1, that it still serves all of it unchanged, followed by Docs' tools and section (D33).
- The MCP smoke test (`packages/tasker-mcp/scripts/smoke.mjs`) keeps working unchanged after the split, as proof nothing regressed, and grows a section per tool.
