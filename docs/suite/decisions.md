# Decisions and open questions

Short ADR-style records. Add one when a task settles something; change the status of an old one rather than deleting it.

## Decided (2026-12-01, planning)

**D1. scaffold is a suite of tools that help agents work on projects.** Each tool tracks information that serves both agents (structured, over MCP) and the humans contributing (readable, in the web UI). New tool ideas are judged by that.

**D2. Docs comes first; Evidence and Diagram build on it.** Docs is the asset store for Evidence's images and the storage for diagrams.

**D3. Pull the shared layer out of Tasker before building Docs.** Actors, tokens, activity, migrations, MCP context and the server move to `platform-core` and `platform-mcp` (platform.md §1). Doing it before a second tool exists means untangling one tool, not two.

**D4. One server, one database, one MCP endpoint, one web app for all tools.** Cross-tool work (attaching a doc to a task, evidence with screenshots, diagram nodes linking to tasks) needs shared identity and one connection. Each tool is still its own set of packages, plugged in as a module (platform.md §3).

**D5. Modules talk through ports declared by the module that needs them, wired by the server's composition.** Tasker never imports Docs at runtime. Same rule as constructor injection inside a module, one level up.

**D6. Tools refer to each other with URIs** (`task://`, `doc://`, `asset://`, `#node=`), resolved through a link registry each module registers with (platform.md §5).

**D7. Existing migration names never change; new ones are prefixed by module** (`docs/0001_collections`). Platform tables keep living in Tasker's historical migrations, so Tasker is always loaded.

**D8. Files are stored outside the database**, content-addressed by sha256, behind a `BlobStore` interface: filesystem now, S3-compatible later. The database keeps metadata and the hash (docs.md §3).

**D9. Agents upload through one-time upload URLs, never base64 in a tool call.** `request_upload` returns the URL and a curl command. A local-path tool exists for stdio only; small text can be sent inline (docs.md §4).

**D10. Docs have no version history for now** (the person's decision). Content is overwritten in place, guarded by `expected_version`; activity records that it changed. A revisions table can be added later without restructuring.

**D11. Agents read docs by outline and section, not whole.** `get_doc` returns the outline and small pages in full; long pages are read a section at a time; `search_docs` returns snippets (docs.md §5).

**D12. Evidence is an entity inside Tasker** (the person's decision). It is task-shaped, and Tasker's extension points (detail and summary enrichers, update hooks) fit it exactly. Its only dependency on Docs is the `AssetPort`.

**D13. A space can require evidence before review**, enforced by a `TaskUpdateHook`, with a logged human override (evidence.md §5).

**D14. Diagrams are editable on a canvas in the web UI** (the person's decision), built on React Flow.

**D15. A diagram keeps its meaning and its layout apart** in one JSON document. Agents read and write nodes, edges, groups, descriptions and links; the canvas also writes positions (diagram.md §2).

**D16. Diagrams change through operations against a version**, shared as a pure function by the server and the canvas (diagram.md §3).

**D17. New nodes are placed by ELK with existing nodes pinned**, so an agent's edits never rearrange the person's layout (diagram.md §4).

**D18 (2026-12-01). Rename the server and web packages to `scaffold-server` and `scaffold-web`, and env vars to `SCAFFOLD_*`** (the person's decision). Old `TASKER_*` names are still read as a fallback, with a deprecation line at startup. `tasker-core`, `tasker-mcp` and the `scaffold-tasker` MCP server keep their names: they are the Tasker tool, not the suite. Done in PLAT-8, before PLAT-1, while no other PRs are open.

**D19 (2026-12-01). The automated build loop merges its own PRs** (the person's decision). A PR is merged only after build, tests on SQLite and Postgres, the smoke test, browser checks for UI tasks, CI, and a separate review pass all succeed. The person reviews merged work afterwards and can revert. Outside the loop, the rule in `CLAUDE.md` stands: the person merges.

**D20 (2026-12-01). The loop runs in a sandbox container** with the repository cloned into a Docker volume, a network allowlist, its own Postgres, and only scoped credentials: a fine-grained GitHub token for this repo and a scaffold-tasker API token. It never opens the person's tracker database directly. See `docs/sandbox.md`.

**D21 (2026-12-01, PLAT-1). Database typing across modules: `Db<D extends PlatformDB = PlatformDB>`.** platform-core declares `PlatformDB` (actors, api_tokens, activity); each module's `DB` extends it and binds `Db` once in its own `shared/db.ts`. Platform code takes the plain `Db`; modules hand it a handle or transaction through `asPlatformDb()`, because Kysely's `Transaction<DB>` isn't assignable to `Kysely<PlatformDB>`. Details and the alternatives in [platform.md §2](platform.md#database-typing-plat-1). PLAT-1 also moved `env.ts` (`readEnv`, added by PLAT-8 after the plan was written) to platform-core with the other shared helpers, since the `SCAFFOLD_` variables belong to the suite.

**D22 (2026-12-01, PLAT-2). Platform entities reach module data through ports, and the logger takes any module's executor.** `ActivityService` used to join `tasks` and `spaces`; now it asks an `ActivitySubjectResolver` (declared in platform-core, implemented by Tasker's `TaskActivitySubjects`, wired in Tasker's `container.ts`) to turn `get_activity`'s task and space filters into ids and to label each entry with its task ref and space key, so platform-core has no runtime import from tasker-core. The resolver holds its module's own `db`, like `ViewQueryFilters`, since it only reads outside transactions. Labelling is two batched lookups instead of a join; the output is unchanged. `ActivityLogger.log` and `ActorRepository.ensure` accept `Db<D extends PlatformDB>` and narrow it with `asPlatformDb` inside, instead of every module call site wrapping its `trx` (platform.md §2).

**D23 (2026-12-01, PLAT-3, settles Q2). No platform baseline migration; the tasker module is always loaded.** The platform tables (`actors`, `api_tokens`, `activity`) stay in Tasker's historical migrations. Every deployment loads Tasker, so a baseline (`platform/0000_baseline`, creating them only if missing) would be code with no user, and "create if missing" migrations are easy to get subtly wrong across dialects. Taken from Q2's recorded leaning by the build loop. Platform does have its own (empty) migration registry, run after Tasker's historical migrations and before every module's (D25), for PLAT-4's `platform/0001_activity_subject`. Revisit if a module set without Tasker is ever wanted.

**D24 (2026-12-01, PLAT-3). How the module contract fills in what platform.md §3 left open.** (1) `createServices` takes a fourth argument, `platform`: the scope's `actors`, `tokens` and `activity` services, because Tasker's services depend on them and building second copies per module would be wasteful and confusing. (2) The platform's `ActivityService` gets its `ActivitySubjectResolver` (D22) from the one module that declares `activitySubjects` (Tasker), built once per `open`; PLAT-4 generalises it. (3) Needs are supplied with `withNeeds(module, needs)`, which returns a module needing nothing more; `Scaffold.open` takes only those, enforced by the compiler (`createServices` is a property, so its `needs` parameter is checked contravariantly). Chosen over a `needs` map keyed by module name in `open`'s options, which needs heavy mapped types to check. (4) `Root.db` is typed `Root<any>` in the contract, since one handle carries every module's tables; each module binds it to its own `DB`. (5) The connection code (`resolveDatabaseUrl`, `createDatabase`, `describeDatabase`, with `better-sqlite3` and the optional `pg`) moved to platform-core with the migrator; tasker-core re-exports it. (6) The "database created by the current release" in the platform test is built in the test, by running Tasker's migration registry through Kysely's Migrator with the release's settings and inserting rows, not committed as a binary: it then works on SQLite and Postgres alike and can be read in review. `LinkResolver` is only declared (scheme names) until PLAT-5.

**D25 (2026-12-01, PLAT-3 review). The composed migrator runs in ordered passes and tolerates migrations of modules it didn't load.** Kysely's Migrator sorts the names it is given alphabetically (so `docs/...` would run before `platform/...`) and refuses to run when the table records a name its provider doesn't list (so a process loading fewer modules than the database has seen, such as the stdio MCP server or `TaskerService.open` next to a fuller HTTP server, would fail to start). `migrateToLatest(db, sources)` therefore runs one Migrator per pass, in this order: (1) every unprefixed name, i.e. Tasker's historical `0001_initial` to `0008_custom_fields`, which create the platform's tables (D23), so `platform/0001_activity_subject` (PLAT-4) can alter `activity` on a fresh database; (2) the platform's `platform/...` migrations; (3) each module's prefixed migrations, in the order the modules are loaded. Within a pass names run alphabetically. Every pass also lists as a no-op each already-applied name that another pass of this run defines, or whose prefix belongs to a source that isn't loaded, so Kysely's missing-migration check passes and nothing already applied runs again. **Older build, newer database** (round-3 review): an applied name with the prefix of a loaded source (`platform/`, `tasker/`, ...) that this build doesn't define, or an unprefixed name outside Tasker's historical set, means a newer build of that module has migrated the database (say the HTTP server was upgraded and a stdio MCP server still runs the old dist). The migrator then throws a `CONFLICT` `ScaffoldError` ("this build is older than the database", with a hint to update and rebuild) instead of starting on a schema it doesn't know, as the pre-suite tasker migrator did through Kysely's check. The check runs before each pass and on every re-read of the concurrency retry below; another process of the same build only ever records names this build knows, so it never trips the check. Chosen over handing the migrator every known module's migrations, which would make platform-core (or every process) depend on all modules, and over sort-friendly names, which can't change for existing rows. Every name is prefixed with its source's name (`platform/`, `tasker/`, `docs/`); the only unprefixed names allowed are Tasker's eight historical ones, from the `tasker` source. Anything else throws, since it would silently run in the wrong pass. The module name `platform` is reserved. **Concurrent starts** (corrected in the round-2 review): several processes (the HTTP server, stdio MCP servers, the admin CLI) may migrate one database at once, with the same or different module sets. Each pass runs under a migration lock: Kysely's advisory lock on Postgres, and on SQLite a `begin immediate` transaction (`LockingSqliteDialect`; Kysely's own SQLite adapter takes no lock, so two connections both ran `0001_initial`). The applied names are read again before each pass, but that read is outside the lock, so another process can record more names before the pass gets the lock. When Kysely then reports a previously executed migration as missing, the pass reads the names again and retries, for as long as each new read finds names the last one didn't. The set only grows, so this ends. A migration that fails throws a `CONFLICT` `ScaffoldError` with a recovery hint. On SQLite the lock is the database's write lock and is held for the whole pass: other processes can still read (WAL), but their writes wait and fail with SQLITE_BUSY after their 5s `busy_timeout`, so migrations stay short (schema changes and small backfills, not long rewrites). Releasing it commits only while the transaction is still open, so an error after which SQLite rolled back by itself (SQLITE_FULL, I/O errors) isn't replaced by "no transaction is active". Two processes opening the same new SQLite file both switch it to WAL, and SQLite answers one of them SQLITE_BUSY without waiting (deadlock avoidance), so `createDatabase` retries that pragma for up to 5s. Tested with two child processes migrating, or opening a `Scaffold` on, one new database at once (a SQLite file and a Postgres schema), and in one process with one connection held between its read and its pass while the other finishes.

## Open questions (settle in the task named, record the answer here)

**Q1 (decided 2026-12-01, see D18).** Rename `tasker-server` and `tasker-web`, and the env var prefix? Yes.

**Q2 (decided 2026-12-01, see D23).** Should platform own a baseline migration (`platform/0000_baseline`, creating `actors`, `api_tokens`, `activity` only if missing) so a module set without Tasker works? Not needed while every deployment loads Tasker. Lean: no, until there's a reason.

**Q3 (DIAG, package task).** Diagram MCP tools in their own `diagram-mcp` package or in `docs-mcp`? And does diagram-core register its doc kind through Docs' `needs`, or does docs-core depend on diagram-core directly? Lean: separate package, registration through `needs`.

**Q4 (DOCS, assets task).** Generate thumbnails on the server (needs an image library such as `sharp`, a native dependency) or let the browser scale? Lean: browser first; add thumbnails if pages with many screenshots get slow.

**Q5 (DOCS, web editor task).** Keep a textarea with preview, or adopt a rich markdown editor (Milkdown, TipTap with markdown)? Lean: textarea first, revisit after using it.

**Q6 (DOCS, collections task).** Should a collection optionally belong to a Tasker space, so a project's docs and tasks group together? Lean: a nullable `space` link through a URI, shown in the sidebar under the space; no hard dependency.

**Q7 (Evidence, gate task).** Do superseded evidence records count for the review gate? Lean: no, only `current` ones.

**Q8 (DIAG, editor task).** Edge routing: React Flow's built-in smooth-step edges, or ELK's orthogonal routes stored as points? Lean: built-in edges, with manual waypoints the person can add.

**Q9 (later).** Checking a diagram against the code: flag nodes whose `file://` links no longer exist, or whose code changed a lot since the diagram was edited. Needs the server to see the repository, which it doesn't today. Idea only.
