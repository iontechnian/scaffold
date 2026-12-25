# The scaffold suite: Platform, Docs, Evidence, Diagram, GitHub and runners

scaffold is a suite of tools that help an agent work on a project. Each tool tracks and represents project information in a way that serves both the agents doing the work and the humans contributing alongside them: agents get structured data over MCP, humans get a readable view of the same data in the web UI. Tasker is the first tool. This folder holds the design of the tools after it, and of the shared layer they need.

Platform, Docs, Evidence, Diagram and the GitHub integration are built; the one-instance work (instance.md) is mostly built, and runners and sandboxes (runner.md) are in progress. These notes hold the design that the tasks in the **PLAT**, **DOCS**, **DIAG**, **GH** and **RUN** spaces (and the *Evidence* list of **TASKER**) relied on, with its reasons, so an agent or person can pick one up without re-deriving it. Read this file first, then the one the task points at.

The notes were written as plans before their tasks. A built note isn't updated per task: the current layout is in each package's `CLAUDE.md`, and where a note and the code disagree, the code and the package notes are right. Each note says its status under its title; the table below repeats it.

| File | Status | What it holds |
| --- | --- | --- |
| [platform.md](platform.md) | Built | The shared layer pulled out of Tasker: identity, tokens, activity, migrations, the module contract, links between tools, one server. |
| [docs.md](docs.md) | Built | Docs: collections, markdown pages, assets and file storage, agent uploads, attachments, the web UI. |
| [evidence.md](evidence.md) | Built | Evidence: structured proof of work on a Tasker task, stored in Tasker, with images kept in Docs. |
| [diagram.md](diagram.md) | Built | Diagram: nodes and arrows with documented meaning, stored as a doc, edited on a canvas, readable by agents. |
| [github.md](github.md) | Built (open: GH-13 webhooks, GH-14 ideas) | GitHub: an instance-wide connection, a repo per space, pull requests linked to tasks, polling sync and optional status automation. |
| [instance.md](instance.md) | Mostly built (open: `scaffold sandbox up`, RUN-10; PLAT-23, PLAT-24, RUN-13) | One instance (`PLAT`): Postgres only, always authenticated (sign-in for people, tokens for the rest), MCP over HTTP only, and the `scaffold` CLI that manages an instance and provisions sandboxes. |
| [runner.md](runner.md) | In progress (phase 1 built, phases 2 and 3 open) | Runners and sandboxes: a host launcher makes sandboxes from definitions stored in scaffold, spaces are assigned to them, and the runner inside builds, reviews and merges released tasks (the `RUN` space). |
| [decisions.md](decisions.md) | Current | The index of decisions taken so far and of the open questions each task must settle; each one, with its reasons, is a file in [decisions/](decisions/). |
| [plan.md](plan.md) | Historical | The phases and order the Platform, Docs, Evidence, Diagram and GitHub tasks were built in; all done, kept as a record. |

## The tools

- **Platform** is not a tool the person sees. It is the shared layer: who is acting (actors, personas, tokens), what happened (the activity log), how the database is migrated, how tools refer to each other's objects, and the one server that hosts every tool's MCP tools, HTTP routes and web UI.
- **Docs** stores markdown pages and files (images, video, anything else). Pages are organised into collections as a knowledge base, like ClickUp Docs. Files are also the asset store for the other tools. Docs and files can be attached to tasks.
- **Evidence** is a structured record an agent attaches to a task to show what it did: before/after screenshots, test runs with their output, notes and links. It is part of Tasker. Its images are Docs assets.
- **Diagram** draws text nodes and arrows to explain a system visually. Every node and arrow can carry a description and links to code, docs and tasks, so an agent can read a diagram as a structured model of the architecture. A diagram is a doc of kind `diagram`; Docs stores it and the Diagram tool views and edits it.
- **GitHub** links the pull requests of a space's repository to its tasks: a task shows its PRs and their state, and a space can opt in to moving tasks when their PRs open or merge. An admin connects the instance once with a token stored encrypted. It is a module like the others, built in the **GH** space.
- **Runners** build released work without a person watching: a space is assigned to a runner in a sandbox, which builds, checks, reviews and hands off (or merges) its tasks, and scaffold shows the runners, their runs and each run's stages and decisions. It is the `runner` module (runner-core, runner-mcp) plus the runner program, scaffold-runner, which runs in the sandbox, not in the server.

```
            web UI (one app)           MCP (one endpoint)          HTTP API (and the scaffold CLI)
                  \                          |                         /
                   +---------------- server: composes modules -------------------+
                   |                |                |               |            |
             tasker module     docs module     diagram module   github module  runner module
          (tasks, evidence,   (collections,   (model, ops,     (connection,   (runners, spaces
           playbooks, ...)     docs, assets,   layout, mermaid; space repos,   assigned, runs,
                   |           attachments)    a doc kind)      PRs, sync)     stages, sandboxes)
                   +----------------+----------------+---------------+------------+
                                                     |
                                    platform: actors, users, tokens, activity, links,
                                     migrations, ids, clock, errors, blob store
                                                     |
                                           one Postgres + one file store

     scaffold-runner (in a sandbox) --- HTTP, its own token (its agents use /mcp) ---> server
```

## Vocabulary

Use these words in code, tasks and UI text.

- **Module**: one tool's server-side code as the platform sees it: its migrations, its services and what it contributes to MCP, HTTP and the web UI. Tasker, Docs, Diagram, GitHub and Runner are modules.
- **Link** (or **resource URI**): the way one tool refers to another tool's object, as a URI such as `task://TASKER-12`, `doc://arch/overview`, `asset://ast_...` or `doc://arch/system-map#node=api`. See [platform.md §5](platform.md#5-links-between-tools).
- **Collection**: a named group of docs with a short key, e.g. `arch`. The top level of the knowledge base.
- **Doc**: one item in a collection's tree. It has a **kind**: `markdown` (a page), `file` (an asset placed in the tree) or `diagram`.
- **Asset**: a stored file (image, video, PDF, log...) with its metadata. Assets live in the **blob store**, not the database. An asset need not appear in any collection: evidence screenshots are assets that only their evidence points at.
- **Attachment**: a link from a subject (a task, later anything with a URI) to a doc or asset.
- **Evidence**: a record on a task made of **sections** (before/after, images, test run, note, link).
- **Diagram model**: a diagram's meaning (nodes, edges, groups, descriptions, links). The **layout** (positions, sizes, waypoints) is stored separately in the same doc.

## Scope

In scope: the platform split, Docs with uploads and attachments, Evidence in Tasker with a review gate, Diagram with a canvas editor in the web UI and MCP read/write for agents.

Out of scope for now: version history for docs (decided: not now), real-time collaborative editing, comments on docs, permissions finer than "any authenticated actor", checking diagrams against the code they describe, and the Modular Interface versions of these screens. They are listed as ideas in DIAG-9.

## Working on a task here

Same workflow as TASKER: [docs/task-workflow.md](../task-workflow.md), one branch and worktree per task, PR for review. When a task changes a decision in [decisions.md](decisions.md), or settles an open question, update the docs in the same PR.
