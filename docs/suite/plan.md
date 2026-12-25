# Plan

**Status: historical.** Every phase below is done (PLAT-1 to PLAT-8, DOCS-1 to DOCS-10, TASKER-37 to TASKER-39, DIAG-1 to DIAG-8, GH-1 to GH-12); only GH-13 (webhooks), GH-14 and DIAG-9 (ideas) are open. Kept as a record of the order the suite was built in and of how its tasks were planned; it isn't updated any more. Current state: [README.md](README.md) and each package's `CLAUDE.md`. Later plans live in their own notes ([instance.md](instance.md) §6, [runner.md](runner.md) §9).

One task per step below, in Tasker: the **PLAT**, **DOCS**, **DIAG** and **GH** spaces, and the *Evidence* list in **TASKER**. Each task's description names the doc sections it relies on and ends with a "Done when" line; this page is the map. Tasks sit in Backlog until the person moves them to To Do. Dependencies are recorded on the tasks (`depends_on`, across spaces too), so a task only shows as ready once what it needs is done.

## Phases

**Phase 1: platform split** (PLAT, list *Platform split*). Rename the server and web packages, then pull the shared layer out of Tasker with no behaviour change, then add what other tools need. See [platform.md](platform.md).

| Ref | Task | Depends on |
| --- | --- | --- |
| PLAT-8 | Rename the server and web packages and env vars (D18); first, while no other PRs are open | |
| PLAT-1 | Create `@scaffold/platform-core` and move the shared helpers | PLAT-8 |
| PLAT-2 | Move the actor, token and activity entities | PLAT-1 |
| PLAT-3 | Module contract, `Scaffold` handle and composed migrator | PLAT-2 |
| PLAT-4 | Activity subjects for things that aren't tasks | PLAT-3 |
| PLAT-5 | Link registry and resolvers for `task://` and `space://` | PLAT-3 |
| PLAT-6 | `@scaffold/platform-mcp`: shared `run()`, instructions preamble, module composition | PLAT-3 |
| PLAT-7 | Server and web app compose modules | PLAT-5, PLAT-6 |

**Phase 2: Docs** (DOCS). Storage first, then pages, then the web UI. See [docs.md](docs.md).

| Ref | Task | Depends on |
| --- | --- | --- |
| DOCS-1 | docs-core and docs-mcp, the module, collections | PLAT-4, PLAT-5, PLAT-7 |
| DOCS-2 | Markdown pages: doc entity, tree, kind registry, `doc://` links | DOCS-1 |
| DOCS-3 | File storage: `BlobStore`, filesystem and memory stores, data dir | DOCS-1 |
| DOCS-4 | Assets: metadata, content serving, media types, file docs | DOCS-2, DOCS-3 |
| DOCS-5 | Read by outline and section, edit a section, `search_docs` | DOCS-2 |
| DOCS-6 | Agent uploads: `request_upload`, the upload PUT, `upload_file` | DOCS-4 |
| DOCS-7 | Attachments on tasks, shown on `get_task` | DOCS-4, PLAT-5 |
| DOCS-8 | Web: Docs section, page tree, markdown and file viewers | DOCS-4, DOCS-5 |
| DOCS-9 | Web: markdown editor with paste/drop uploads | DOCS-8, DOCS-6 |
| DOCS-10 | Web: Attachments in the task drawer | DOCS-7, DOCS-6 |

**Phase 3: Evidence** (TASKER, list *Evidence*). See [evidence.md](evidence.md).

| Ref | Task | Depends on |
| --- | --- | --- |
| TASKER-37 | Evidence entity, MCP tools, `get_task` output | DOCS-4, DOCS-6, PLAT-5 |
| TASKER-38 | Review gate: require evidence before review | TASKER-37 |
| TASKER-39 | Web: Evidence in the task drawer | TASKER-37, DOCS-8 |

**Phase 4: Diagram** (DIAG). See [diagram.md](diagram.md).

| Ref | Task | Depends on |
| --- | --- | --- |
| DIAG-1 | diagram-core: document, validation, the `diagram` doc kind | DOCS-2 |
| DIAG-2 | Operations against a version, readable activity | DIAG-1 |
| DIAG-3 | Layout: place new nodes with ELK, auto-arrange | DIAG-1 |
| DIAG-4 | Agent tools: `get_diagram`, `create_diagram`, `edit_diagram` | DIAG-2, DIAG-3 |
| DIAG-5 | Mermaid import and export | DIAG-4 |
| DIAG-6 | diagram-web and a read-only canvas with inspector | DIAG-1, DIAG-3, DOCS-8 |
| DIAG-7 | Canvas editor with undo and op-based saving | DIAG-6, DIAG-2 |
| DIAG-8 | Embed diagrams in markdown pages | DIAG-6 |

**Phase 5: GitHub** (GH). See [github.md](github.md) and decisions D62 to D68.

| Ref | Task | Depends on |
| --- | --- | --- |
| GH-1 | Design notes: github.md and its decisions | |
| GH-2 | github-core and github-mcp packages, module skeleton, the `GitHubApi` port | GH-1 |
| GH-3 | Instance-wide connection: `SecretBox`, encrypted token, admin-only, HTTP and CLI | GH-2 |
| GH-4 | Assign a repo to a space | GH-3 |
| GH-5 | Pull requests and their links to tasks: storage, matching, get_task, `github-pr://` | GH-3, GH-4 |
| GH-6 | MCP: `link_pull_request` / `unlink_pull_request` and agent instructions | GH-5 |
| GH-7 | Sync by polling, plus "sync now" | GH-5 |
| GH-8 | Process settings: move tasks when their PRs open or merge | GH-5 |
| GH-9 | Link existing tasks' `metadata.pr` URLs | GH-8 |
| GH-10 | Web: GitHub connection settings for admins | GH-3 |
| GH-11 | Web: GitHub repo in Space settings | GH-4 |
| GH-12 | Web: Pull requests in the task drawer, PR badges on cards | GH-5 |
| GH-13 | Webhook receiver (Backlog; needs Q11) | GH-7 |
| GH-14 | Ideas: GitHub App, several repos per space, issues, more | |

**Ideas, not planned:** DIAG-9 collects them: checking diagrams against the code, live collaboration, Modular Interface commands, an S3 blob store, doc history, comments on docs, thumbnails.

## Parallelism

Phase 1 is a chain from PLAT-8 to PLAT-3; then PLAT-4, PLAT-5 and PLAT-6 can run at once. In phase 2, DOCS-2 and DOCS-3 are independent, as are DOCS-5 and DOCS-4. Evidence (phase 3) and the diagram model (DIAG-1 to DIAG-5) can run alongside the Docs web tasks, since they only need Docs' storage and pages. The canvas tasks wait for the Docs web section (DOCS-8). In phase 5, GH-6, GH-7, GH-8 and GH-12 can run at once after GH-5, and GH-9 follows GH-8 (its backfilled links must be marked handled by the automation's `acted_state`, github.md §7); the web tasks GH-10 and GH-11 can run alongside the backend once their API exists.

## Rough size

The platform split is mostly moving code; its risk is in PLAT-3 (composition and migrations) and PLAT-6 (keeping the MCP instructions intact). Uploads (DOCS-6) and the canvas editor (DIAG-7) are the largest single tasks. Treat the order as the commitment and the size as a guess.

## When this plan changes

Update the tables here and the task descriptions together. If a task is split or dropped, note it in the task's comments and here, so the two never disagree about what a ref means.
