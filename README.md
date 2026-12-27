# scaffold

A collection of tools that connect with agentic systems. Each tool is designed AI-first: agents get a precise, well-described interface; humans get a UI to see and steer what agents are doing.

| Tool | Status | What it is |
| --- | --- | --- |
| **Tasker** | v0.1 | ClickUp-style task manager shared by humans and agents (MCP + web UI) |

Agents reach every tool through one MCP server, `scaffold`, at the server's `/mcp` over HTTP.

## Layout

```
packages/
  platform-core/   shared layer for every tool: errors, ids, clock, Db typing, env, small helpers
  platform-mcp/    MCP layer for every tool: run(), the instructions preamble, createMcpServer(scaffold, modules)
  tasker-core/     domain model, storage (Kysely on Postgres), service layer, tests
  tasker-mcp/      Tasker's MCP tools as an McpModule (taskerMcp), and a Tasker-only createMcpServer(svc) for tests
  scaffold-server/ HTTP API, the scaffold MCP server (over HTTP at /mcp), web UI host, token auth, host commands (init, migrate, reset-admin), the scaffold-admin alias, Dockerfile
  scaffold-cli/    the `scaffold` command: login profiles, token and user commands over HTTP, `scaffold server ...`
  scaffold-web/    React UI: board, list, task drawer, live activity feed
```

All interfaces go through `TaskerService` in `tasker-core`, so rules (activity logging, status semantics, leases, validation) live in exactly one place.

## Contributing (agents included)

Each task in the `TASKER` space is built on its own branch in its own git worktree (`.worktrees/<REF>`) and lands through a pull request. Agents follow [docs/task-workflow.md](docs/task-workflow.md). In Claude Code, `/build-task TASKER-15` runs it with the Developer agent.

## Requirements

Node **22+** (`.nvmrc` pins 26). With nvm-windows: `nvm use 26`.

scaffold runs on **Postgres** only (SQLite support was removed, decisions.md D86). The tests need one too: each test makes its own schema in it and drops it afterwards. With Docker, `compose.test.yaml` starts a disposable one that `npm test` finds by itself; otherwise point `SCAFFOLD_TEST_DATABASE_URL` at a database the tests may create schemas in.

```sh
npm install
npm run build
docker compose -f compose.test.yaml up -d --wait   # the test database, on 127.0.0.1:55432
npm test
```

To run the server or the MCP server outside Docker, set `SCAFFOLD_DATABASE_URL=postgres://user:pass@host:5432/db` (an empty database; migrations run at startup), run `node packages/scaffold-server/dist/index.js init --admin <you>` once (`scaffold server init` through the CLI) to make the first admin and a CLI token, then start it and sign in to the web app; every request is authenticated, on loopback too (decisions.md D87). Coming from SQLite: `scaffold-server import-sqlite <file>` copies a SQLite database into an empty Postgres one; see [Moving a SQLite tracker to Postgres](#moving-a-sqlite-tracker-to-postgres).

After pulling, rerun `npm install` (or `npm ci`) before `npm run build` whenever the change adds or renames a workspace package under `packages/`: only the install creates the new package's `node_modules` link, and without it the build and the servers fail to resolve it. Running it after every pull is the simple habit.

## Tasker

### Concepts

- **Space** (e.g. `WEB`) → **List** → **Task** → **Subtasks**. Tasks get human-friendly refs like `WEB-12`.
- **Statuses** are custom per space, but every status maps to a fixed **category**: `backlog | todo | in_progress | review | done | cancelled`. Agents can always say `"done"` without knowing a space's status names.
- **Space settings** (gear next to a space in the web UI): rename and describe a space, archive or unarchive it, and add, rename, recolour, re-categorise, describe, reorder and delete its statuses (tasks in a deleted status move to one you pick). A space always keeps at least one To do, In progress and Done status. Space and status **descriptions** show up in `get_overview` and `space://KEY`, so agents know what a space or status is for. Editing happens in the UI (HTTP API) only for now, not over MCP.
- **Actors**: every write is attributed to a human or agent; everything lands in an **activity log**.
- **Dependencies**: `A depends_on B`. A task is *blocked* while it (or any ancestor) has an open dependency. *Ready* = open, unblocked, no open subtasks.
- **Claims/leases**: `claim_task` atomically leases a task to an agent (assigns it, moves it to in progress) so parallel agents never collide. Leases expire, so crashed agents don't hold work forever.
- **Comment kinds**: `comment | progress | question | decision | result`, which lets humans skim what an agent did and where it needs input.
- **Metadata**: free-form JSON per task for agent bookkeeping (branch, PR URL, files touched).
- **Custom fields**: typed fields per space (`text | number | select | date`), defined with the `create_field` / `update_field` tools (or `POST/PATCH /api/spaces/:space/fields`). Set values with `fields: {"Effort": 3, "Area": "Backend"}` on `create_tasks` / `update_task` (`null` clears one), and filter with `query_tasks` `fields` (a value for equality, an array for any-of). `get_overview` lists each space's fields; the web UI shows them as list columns and in the task drawer.

### Use it from an agent (MCP)

The MCP server is called `scaffold` and serves every tool's MCP tools (Tasker's, Docs', Diagram's, GitHub's and the runners') at the running server's `/mcp`, over HTTP only (decisions.md D88): start the server (`npm run scaffold:server`, or `docker compose up -d`) and point the client at `http://<host>:4317/mcp` with an agent token. The token says who the agent is.

This repo ships a `.mcp.json` for a server on this machine:

```json
{ "mcpServers": { "scaffold": { "type": "http", "url": "http://127.0.0.1:4317/mcp", "headers": { "Authorization": "Bearer ${SCAFFOLD_TOKEN}" } } } }
```

Claude Code expands `${SCAFFOLD_TOKEN}` from the environment it was started in, so set `SCAFFOLD_TOKEN` to an agent token (`scaffold token create my-claude`, or the web app's Access tokens screen) before starting `claude`. If it isn't set, the header goes out as the literal `Bearer ${SCAFFOLD_TOKEN}` and the server answers 401. To keep the token out of the environment, add a local-scope server of the same name instead, which takes precedence over `.mcp.json` (the alternative to the variable):

```sh
claude mcp add --scope local --transport http scaffold http://127.0.0.1:4317/mcp --header "Authorization: Bearer scf_..."
```

Because the URL doesn't depend on the directory Claude Code starts in, a session started in a subfolder connects too. For another machine or every project, use `--scope user` and the server's address. Every request needs a token or a signed-in session, on loopback too (decisions.md D87): there is no `SCAFFOLD_AUTH=none` any more.

To expose only some tools (a smaller context for a client that needs only Tasker, say), start the server with `SCAFFOLD_MCP_MODULES` set to a comma-separated list of modules, e.g. `SCAFFOLD_MCP_MODULES=tasker`. `tasker` must be in the list. Every module stays loaded either way, so links and attachments keep working.

**Migrating from the stdio server.** Until PLAT-18 the server also ran over stdio (`scaffold-mcp`, `npm run mcp`, `packages/scaffold-server/dist/mcp-stdio.js`), configured with `SCAFFOLD_ACTOR`, and served `upload_file`. All three are gone: replace a stdio entry with the HTTP one above (the repo's `.mcp.json` already has it; a user-scope entry in Claude Code: `claude mcp remove --scope user scaffold`, then `claude mcp add --scope user` as above), drop `SCAFFOLD_ACTOR` (create an agent token for that identity instead), and upload files with `request_upload`. Tool names (`mcp__scaffold__*`) don't change. Clients still on the pre-DOCS-11 name `scaffold-tasker` also rename the entry to `scaffold` and their allowlists from `mcp__scaffold-tasker__*` to `mcp__scaffold__*`.

Tools: `get_overview`, `query_tasks`, `get_task`, `create_tasks`, `update_task`, `claim_task`, `release_task`, `add_comment`, `set_dependency`, `get_activity`, `create_space`, `create_list`, `register_agent`. The server also sends workflow instructions to the client on connect.

Checklists: `edit_checklist` adds, ticks, unticks, renames, moves and removes a task's checklist items in one call (refer to items by their 1-based index from `get_task`, their exact text, or their id). `create_tasks` takes an optional `checklist: string[]` per task, and task summaries show `checklist: { done, total }` when a task has one.

Resources: every task is readable as `task://WEB-12` (same JSON as `get_task`) and every space as `space://WEB` (statuses, lists and open top-level tasks), so clients can attach them as context. In Claude Code, type `@` and pick a task. Listing shows the 100 most recently updated open tasks; refs autocomplete.

#### Prompts and playbooks (your team's process)

Two prompts appear as slash commands in MCP clients:

- `plan_goal(goal, space?, list?)` breaks a goal into tasks, subtasks and dependencies, as the **Planner**.
- `review_task(task)` checks work against the task's "Done when" line and records the verdict, as the **Reviewer**.

Each prompt combines fixed tasker mechanics (which tools to call, in what order) with a **playbook**: your team's conventions, as plain text you can edit. Playbooks resolve per space: space override, then instance override, then the built-in default. Edits apply on the next prompt with no reconnect. Customised playbooks also show up in `get_overview` and `get_task` as `process`, so agents follow them even without a prompt.

```sh
scaffold playbook list
scaffold playbook show review --space WEB
scaffold playbook set review --space WEB --file review.md      # or pipe text on stdin
scaffold playbook reset review --space WEB
```

Admins can also edit a space's playbooks in the web UI (Space settings, under Process: save, reset to default, and a history, newest first, 20 changes at a time with *Show older* up to the latest 100, where you can compare an earlier version with the current text and restore it; restoring a reset resets the space again), and agents with an admin token through the MCP tools `get_playbook`, `set_playbook` and `reset_playbook` (`get_playbook` is open to everyone). Every change is in the activity log with the old and new text. Playbook text goes into other people's agents, so changing it is admin-only (see roles below): members get `403 FORBIDDEN` from the API and the FORBIDDEN error from the tools, and don't see the editor. Custom prompts and process settings are admin-only too.

**Custom prompts** are whole prompts of your own, listed next to the two built-in ones: a name, declared arguments and a template body whose `{{argument}}` placeholders are filled per call.

```sh
scaffold prompt set triage_bug --file triage.md --title "Triage a bug" --arg "task:Task ref:required" --arg "notes:What you know"
scaffold prompt list
scaffold prompt show triage_bug
scaffold prompt delete triage_bug
```

Each `--arg` is `name[:description][:required|:optional]` (the flag only when the last segment is exactly that, in lowercase); every `{{name}}` in the body must be declared and every declared argument used. On an existing prompt the `--arg` list replaces the arguments, but an `--arg` that leaves out the description or the flag keeps that argument's current one, and leaving out `--title`/`--description` keeps them. Names can't be `plan_goal` or `review_task` (customise those through playbooks). MCP clients see a new or deleted prompt on their next request; an edited body applies on the next call. Writes are logged in the activity log and are CLI-only for now.

#### Agent identities (personas)

A connection's *default* identity is its token's actor. Specialised agents that share one connection (e.g. Claude Code subagents) each act as their own **persona**:

1. Register each persona once (idempotent):
   `register_agent({ id: "reviewer", display_name: "Reviewer", description: "Reviews finished work" })`
2. Pass `actor` on every call made in that role:
   `add_comment({ actor: "reviewer", task: "WEB-3", kind: "result", body: "LGTM" })`

The comment, activity entry, claim/lease and assignee all belong to **Reviewer**, and the UI shows that name. Each action also records `via`, the real connection behind it (shown as "via claude-code"), so you can always audit which session did what.

Safeguards: only registered personas can be used, so a misspelled persona fails with a hint listing the known agents instead of quietly creating a new identity. Only *agents* can be personas, so an agent can never post as a human.

For a Claude Code subagent, add a line to its definition (e.g. `.claude/agents/reviewer.md`): *"When using scaffold tools, always pass `actor: "reviewer"`."*

### Use it as a human (web UI)

```sh
npm run scaffold:server   # http://127.0.0.1:4317 (npm run tasker:web still works)
```

Board (drag cards between statuses), list view, task drawer (edit everything, comment, subtasks), and an activity feed. It polls the activity log, so changes made by agents appear live.

**Saved views:** filter the board or list (assignee, status, priority, tags, ready, closed) and choose **Save as view**. Views appear in the sidebar under their space, or under *Views* for instance-wide ones. Everyone on the instance shares them, and the filters are kept in the URL, so a reload or shared link keeps them. Agents run a view with `query_tasks({ view: "Needs review" })` (or `"WEB/Needs review"`). Any other argument overrides that filter, and `"me"` means whoever runs it.

UI development with hot reload: run `npm run dev -w @scaffold/scaffold-server` and `npm run dev -w @scaffold/scaffold-web` (or `npm run scaffold:dev`) (http://localhost:5173).

### Run it on a server (Docker, multi-user)

One container serves the web UI, the REST API and an MCP endpoint (`/mcp`, Streamable HTTP), so people and agents on other machines share one tasker instance.

```sh
docker compose up -d --build                     # the server plus Postgres, port 4317 (set SCAFFOLD_DB_PASSWORD first)
docker compose exec tasker scaffold server init --admin alice --name "Alice"   # asks for her password, prints a CLI token
```

Then, from any machine with the CLI (`npm i -g @scaffold/cli`, or `node packages/scaffold-cli/dist/main.js` in a checkout):

```sh
scaffold login http://<host>:4317                # approve a new token in the browser, signed in to the web app; stored in ~/.scaffold/cli.json (mode 600)
scaffold login http://<host>:4317 --token        # or paste a CLI token (from init, or the web app's Access tokens screen)
scaffold user create bob --name "Bob"            # asks for Bob's first password
scaffold token create bob-claude --issue --agent --for bob --name "Bob's Claude"
scaffold whoami                                  # --profile <name> picks another instance; SCAFFOLD_URL/SCAFFOLD_TOKEN override
```

`scaffold token list | create | revoke` and `scaffold user list | create | disable | enable | reset-password` go over the HTTP API with the profile's token, so the server checks admin operations as for any caller; they print a short table, or the server's DTO with `--json`. Use a person's token (a CLI token you make yourself on the web app's Access tokens screen, the one `server init` or `server reset-admin` prints, or one an admin issues with `scaffold token create <you> --issue`): agent tokens can't manage tokens or users. `scaffold server init | start | migrate | reset-admin <user> | import-sqlite <file>` are the host commands: they run scaffold-server's own bin beside the database (`SCAFFOLD_DATABASE_URL`, no token), so they work where the server is installed, e.g. in its container. Locked out? `docker compose exec tasker scaffold server reset-admin alice` sets a new password, makes her an enabled admin and prints a new CLI token.

**Roles.** Each token is `member` (the default) or `admin` (`--role admin`). Members can do everything except the admin-only operations: changing playbooks, process settings and custom prompts, archiving or unarchiving spaces and custom fields, deleting statuses, and managing other people's tokens. They get `403 FORBIDDEN` with a hint for those. Members can act only as the agent personas they registered themselves or as shared ones (the built-in prompts' `planner` and `reviewer`); admins can act as any. A persona belongs to the connection that registered it: a persona Bob registers with his own token is Bob's. An agent token created for a human with `--for` (`scaffold token create bob-claude --issue --agent --for bob`, or `scaffold token create bob-claude` signed in as Bob) works for that human: Bob and `bob-claude` share their personas (each can act as and update those the other registered), and `get_overview` shows the link as `you.works_for` and the agent's `owner`. An agent token created without `--for` keeps its own personas, apart from any human's, and only it and admins can act as it. A token for a persona someone already registered needs `--for` naming that persona's human, so registering a name first can't claim someone else's token. `get_overview` shows the caller's role as `you.role`. Tokens issued before roles existed became admin tokens when the database was migrated. The host commands (`scaffold server init` and the rest) act as admins; everything else acts with its token's or user's role.

Each token is printed once; only its hash is stored. Every request needs `Authorization: Bearer <token>` and runs as that token's actor, so all activity is attributed to the right person or agent.

- **Humans** open `http://<host>:4317` and sign in with a username and password (decisions.md D87); the web app keeps no token. An admin adds people on the Users screen (the people icon next to their name in the sidebar), where they also reset passwords and disable or enable users; everyone changes their own password with the key icon there, and signs out beside it. The first admin comes from `scaffold server init`; admins add the others there or with `scaffold user create`.
- **Agents** connect over HTTP. With Claude Code:
  ```sh
  claude mcp add --transport http scaffold http://<host>:4317/mcp --header "Authorization: Bearer scf_..."
  ```
  Personas (`actor`) pick who acts; `via` records which token's connection acted.
- **In the web app**, "Tokens" next to your name in the sidebar opens Access tokens: everyone signed in sees and revokes their own tokens and their agents', and creates an agent token for their own Claude Code (it works for them, like `--for`), shown once with a ready-to-paste `.mcp.json` / `claude mcp add` for `/mcp`, or a CLI token that signs in as themselves, with their role or a lower one, for `scaffold login`. Admins also see and revoke every token and issue tokens for others. Agents can't manage tokens (403), and there are no MCP tools for it, so secrets stay out of agents' transcripts.
- **GitHub:** an admin connects the instance to GitHub once with a personal access token (fine-grained, read access to the spaces' repositories: Metadata, Pull requests, Commit statuses, Contents): set `SCAFFOLD_SECRET_KEY` first (see Configuration), then `scaffold github connect < token.txt` (or `PUT /api/github/connection`). GitHub checks the token before it is stored, encrypted; it is never shown again, only its last four characters. `scaffold github status` (with each repo's last sync and error) and `github disconnect` do the rest. Once a space has a repo (`github repo set`), the server syncs its pull requests every 2 minutes; `scaffold github sync` syncs at once. Only human admins change the connection; there is no MCP tool for it.
- **Admin:** `scaffold token list --all` (with each token's role and, for an agent's, whom it works for) and `scaffold token revoke <tok_id>`. `scaffold-admin` and `tasker-admin`, the old admin CLI, are now aliases: they print a notice and run `scaffold` with the same arguments (decisions.md D89), so they need `scaffold login` first; `process` is now `scaffold settings`.

**Database:** `compose.yaml` runs the server with its own Postgres (data in the `tasker-pg` volume); set `SCAFFOLD_DB_PASSWORD` (e.g. in `.env`) before the first start. Files (Docs' uploads, under `/data/blobs`) are kept in the `tasker-data` volume, not in the database, so back up that volume too. The old `compose.postgres.yaml` overlay is merged into `compose.yaml`; a SQLite instance's data moves across with `scaffold-server import-sqlite <file>` (see [Moving a SQLite tracker to Postgres](#moving-a-sqlite-tracker-to-postgres)).

**Security:** the container speaks plain HTTP. Off a trusted LAN, put it behind a TLS reverse proxy (Caddy, Traefik, nginx) or a private network such as Tailscale; bearer tokens must not cross the internet unencrypted. Behind a proxy, set `SCAFFOLD_PUBLIC_URL` to the address people open (e.g. `https://tracker.example`), or have the proxy send `X-Forwarded-Host` and `X-Forwarded-Proto`: web sign-in and every change made with the session cookie are refused when the browser's `Origin` isn't the server's, and nginx's default `proxy_pass` rewrites `Host` to the upstream. Also set `SCAFFOLD_TRUSTED_PROXIES` to the proxy's address or range (e.g. `172.18.0.0/16`, comma separated): failed sign-ins are throttled per username and per client address, and the client's address is read from `X-Forwarded-For` only when the request comes from one of those. Without it, a request from a private or loopback address (Docker's port forwarding, an unnamed proxy) is throttled per username only. Members can act only as their own and shared agent personas (see Roles; their own identity is still recorded as `via`), and can read and edit everything except the admin-only operations; there are no per-space permissions yet.

### Moving a SQLite tracker to Postgres

scaffold no longer opens SQLite databases (decisions.md D86). `scaffold-server import-sqlite <file>` copies one written by the last SQLite build into an empty Postgres database, once (`scaffold server import-sqlite <file>` through the CLI; it is removed once the trackers have moved). It opens the SQLite file read-only and changes nothing in it. Into a database with no tables it first runs the migrations the SQLite file records; it refuses a database that has rows, or whose migrations differ from the file's; it copies every table in one transaction and prints the row counts of both sides per table, rolling everything back if any differ. `--data-dir <old dir>` also copies Docs' files into `SCAFFOLD_DATA_DIR` (default `~/.scaffold/data`). It needs the optional dependency `better-sqlite3`, which `npm install` adds where it can (prebuilt for Windows, macOS and Linux on x64 and arm64).

For a tracker in `~/.scaffold/tasker/tasker.db` (its files, if any, in `~/.scaffold/tasker/blobs`), from an up-to-date checkout:

1. **Stop everything using the file**: the server (`node packages/scaffold-server/dist/index.js`, `npm run dev -w @scaffold/scaffold-server`), every Claude Code session with the `scaffold` MCP server (it opens the database too), and any runner. The import reads a consistent copy, but anything written after it is lost.
2. **Back up** the folder: copy `~/.scaffold/tasker/` somewhere safe, `tasker.db-wal` and `tasker.db-shm` included if they exist (leave them beside `tasker.db`: they may hold its latest writes).
3. **Install and build**: `npm install && npm run build`. Check that `node -e "require('better-sqlite3')"` prints nothing; if it fails, `npm install better-sqlite3 -w @scaffold/scaffold-server` shows why (without a prebuilt binary it needs a C++ toolchain).
4. **Get an empty Postgres database** the checkout can reach. The simplest is the instance's own: put `SCAFFOLD_DB_PASSWORD=<password>` in a `.env` beside `compose.yaml` and run `docker compose up -d --wait postgres`, which starts only the database, on `127.0.0.1:5432` (`SCAFFOLD_PG_PUBLISH` picks another port), in the `scaffold_tasker-pg` volume that `docker compose up -d` later serves the instance from. Don't start the server on it first: the import migrates it.
5. **Import** (Git Bash or another POSIX shell; in PowerShell set the two variables with `$env:SCAFFOLD_DATABASE_URL = "..."` first):

   ```sh
   SCAFFOLD_DATABASE_URL=postgres://tasker:<password>@127.0.0.1:5432/tasker \
   SCAFFOLD_DATA_DIR=~/.scaffold/data \
     node packages/scaffold-server/dist/index.js import-sqlite ~/.scaffold/tasker/tasker.db --data-dir ~/.scaffold/tasker
   ```

   It ends with a table of row counts and `every count matches`. On a refusal or an error no rows were written (copied files may stay: the next run keeps the complete ones and copies the rest again): read its hint, fix the cause, and run it again (an import that failed partway left no rows, so the same database can be reused).
6. **Point everything at Postgres**: set `SCAFFOLD_DATABASE_URL` (and `SCAFFOLD_DATA_DIR` if you chose another folder) wherever the server and the MCP server get their environment (your shell profile, or `env` in `.mcp.json`). Start the server: it runs the migrations newer than the SQLite file's. Check the web app (spaces, tasks, docs and their images), then restart the Claude Code sessions.
7. Keep the backup until you are satisfied; the old file is no longer read by anything.

### Moving a host-run server into compose

A server started on the host (`npm run scaffold:server`) on `compose.yaml`'s Postgres moves into the `tasker` container without an import: the container serves the same database. Only its files move, from the host's `SCAFFOLD_DATA_DIR` (default `~/.scaffold/data`) into the `tasker-data` volume. In Git Bash, from the main checkout:

```sh
# 1. Stop the host server. Keep SCAFFOLD_SECRET_KEY in .env as it is (a new key means reconnecting GitHub).
echo 'SCAFFOLD_PUBLISH=127.0.0.1:4317' >> .env           # optional: loopback only, as the host server was
docker compose build tasker && docker compose create tasker
MSYS_NO_PATHCONV=1 docker compose cp "$HOME/.scaffold/data/." tasker:/data   # blobs and content-url.key
MSYS_NO_PATHCONV=1 docker run --rm -v scaffold_tasker-data:/data alpine chown -R 1000:1000 /data  # the image runs as node
docker compose up -d
```

Tokens, users and the GitHub connection are in the database, so `.mcp.json`, the CLI's profile and the sandbox's token keep working on the same `http://127.0.0.1:4317`. From then on, picking up merged work is `git pull && docker compose up -d --build` (migrations run as the container starts), and `scaffold server ...` host commands run as `docker compose exec tasker scaffold server ...`.

### Configuration

| Env var | Default | Purpose |
| --- | --- | --- |
| `SCAFFOLD_DATABASE_URL` | none (required) | `postgres://user:pass@host:5432/db`. A `sqlite:` URL stops the server at startup, naming `scaffold-server import-sqlite` |
| `SCAFFOLD_MCP_MODULES` | every module | Comma-separated modules (`tasker`, `docs`, `diagram`, `github`, `runner`) whose tools, resources, prompts and instructions the MCP server exposes at `/mcp`. Must include `tasker`; an unknown name stops the server at startup |
| `SCAFFOLD_PORT` / `SCAFFOLD_HOST` | `4317` / `127.0.0.1` (`0.0.0.0` in Docker) | Web server bind address |
| `SCAFFOLD_DATA_DIR` | `~/.scaffold/data` (`/data` in Docker) | Where Docs keeps uploaded files (`<dir>/blobs/`) and the server its content URL key. Every server process on one database must share it; in Docker, keep it on a volume. Back it up with the database |
| `SCAFFOLD_SECRET_KEY` | none | The key stored secrets are encrypted with (AES-256-GCM): 32 bytes as base64 or 64 hex characters, e.g. `openssl rand -base64 32`. Needed only to connect GitHub (`scaffold github connect`), whose token is stored encrypted under it; set it for the server (`compose.yaml` passes it from `.env`). Keep it and back it up apart from the database: with it missing or changed the connection shows as `locked` until it is set back or GitHub is reconnected |
| `SCAFFOLD_GITHUB_TOKEN` | none | Read only by `scaffold github connect`, as an alternative to pasting or piping the token |
| `SCAFFOLD_GITHUB_SYNC_INTERVAL` | `120` | Seconds between the server's syncs of pull requests from GitHub (each space's repo, changes since the last pass); `0` turns polling off. `scaffold github sync [SPACE]` or `POST /api/github/sync` syncs at once |
| `SCAFFOLD_WEB_DIST` | `packages/scaffold-web/dist` | Where the server finds the built web UI |
| `SCAFFOLD_TEST_DATABASE_URL` | `SANDBOX_POSTGRES_URL`, else `compose.test.yaml`'s (`postgres://tasker:tasker@127.0.0.1:55432/tasker_test`) | The Postgres the test suites make their schemas in |

The variables were called `TASKER_*` before (`TASKER_DATABASE_URL` and so on). Since PLAT-21 the old names are no longer read, by the server, the CLI or `compose.yaml` (`TASKER_PUBLISH`, `TASKER_DB_PASSWORD`): rename them to their `SCAFFOLD_` names, in `.env` files and compose override files too. The server names any `TASKER_*` variable still set in one "Ignored environment variable" line at startup, and says so when `SCAFFOLD_AUTH` or `SCAFFOLD_USER` (removed with the `none` mode) is still set. The Docker image keeps its defaults under `SCAFFOLD_DEFAULT_*` (`HOST`, `PORT`, `DATA_DIR`), which are read last, so a value you set overrides them, in `docker exec` commands too. The packages were renamed too: `tasker-server` is now `scaffold-server` and `tasker-web` is now `scaffold-web`, so a start command such as `node packages/tasker-server/dist/index.js` becomes `node packages/scaffold-server/dist/index.js`. After pulling, delete the leftover `packages/tasker-server` and `packages/tasker-web` folders (their git-ignored `dist` and `node_modules` stay on disk, and the old `dist/index.js` still starts the pre-rename server, which reads only `TASKER_*`), then rerun `npm ci` (or `npm install`) to drop the stale workspace links and rebuild.

The MCP server(s) and the web UI share one Postgres database (17 is what CI runs); migrations run automatically on startup, and several processes may start on one database at once.

### Roadmap ideas

- Status/space management in the UI, folders, custom fields, checklists
- Time tracking, recurring tasks, saved views/filters
- Server-Sent Events instead of polling
- SSO via a trusted reverse-proxy header, per-space permissions
