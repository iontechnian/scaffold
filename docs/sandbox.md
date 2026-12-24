# The sandbox

A Docker container for autonomous development of scaffold. Where its runs spend tokens, and the plan to spend fewer and to move the loop into scaffold, is in [pipeline.md](pipeline.md). Agents run inside it with permission prompts off, so anything destructive they do stays inside the container. They reach the outside world only through a firewall allowlist and two scoped credentials. The runner (below) and the build loop it replaces ([build-loop.md](build-loop.md)) run here.

## What's contained and what isn't

| Inside the sandbox | How it's limited |
| --- | --- |
| The repository | Cloned into a Docker volume, not mounted from your machine. Deleting it loses nothing that isn't pushed. |
| Postgres for tests | Its own container on a private network, in memory, not published to your machine. |
| Network | Outbound traffic is rejected except for npm, GitHub, Anthropic, the Playwright CDN, the Postgres container, and one port on your machine: the tracker's. Everything else on your machine is blocked. |
| Root | Agents run as the `node` user. The only thing they can run as root is the firewall script, which re-applies the same allowlist. |
| Docker | No Docker socket inside, so agents can't start containers or reach your other ones. |

What the sandbox can still reach, and the limit on each:

- **GitHub**, through a fine-grained token for this one repository. It can push branches, open and merge PRs. The branch rule on `main` below blocks force-pushes and deletion, and requires CI to pass before a merge.
- **Your tracker**, through a scaffold API token for an agent actor. It can do what any agent can do over MCP, and the activity log records every change. It never opens your database file.
- **Your Anthropic account**, through Claude Code's login and the runner's `claude setup-token` token. Usage limits are set on your account.

## One-time setup

1. **Tracker.** The sandbox uses your everyday scaffold server, the one your own Claude Code and the web app use: every request to it is authenticated (decisions.md D87), so there is no second server for the sandbox. It can stay bound to `127.0.0.1`; Docker Desktop forwards the container's `host.docker.internal` to your machine's loopback, and the firewall opens only that server's port (`SANDBOX_TASKER_MCP_URL`'s, 4317 by default).

   Before PLAT-21 the sandbox needed a second server in token mode (port 4318), because the everyday one, in `none` mode, ignored tokens. If you still run it, stop it and point `SANDBOX_TASKER_MCP_URL` at your usual port; the sandbox's token keeps working, since both servers used the same database.

2. **Tracker token** (only for the by-hand way below: the launcher issues its own). The sandbox's own agent token, which works for you, signed in with the scaffold CLI (`scaffold login <url>`) or made on the web app's Access tokens screen:

   ```
   scaffold token create sandbox --name "Sandbox" --label sandbox
   ```

3. **GitHub token.** At github.com/settings/personal-access-tokens, create a fine-grained token: resource owner `iontechnian`, only the `scaffold` repository, permissions *Contents: read and write*, *Pull requests: read and write*, *Workflows: read and write* (so agents can change CI), *Metadata: read*. Give it an expiry.

4. **Branch rule on `main`.** In the repository's Settings, Rules, Rulesets, add a ruleset for the default branch: block force pushes, restrict deletions, require a pull request, and require the `test` and `docker` status checks from CI. Private repositories need a paid plan (GitHub Pro or higher) for rulesets; on the free plan, make the repository public or skip this step and rely on CI plus the loop's own checks.

5. **Store the definition** (an admin, signed in with `scaffold login <url>`): `scaffold sandbox apply --file sandbox/definition.json`.

6. **Secrets on the host.** The definition names the secrets it needs (`GH_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN`; the launcher issues `SANDBOX_TASKER_TOKEN` itself). Put their values in `~/.scaffold/sandboxes/scaffold.env` (`NAME=value` lines, `chmod 600`), or in the environment, which wins. The same file takes `GIT_USER_NAME`, `GIT_USER_EMAIL`, `SANDBOX_EXTRA_DOMAINS` and `SANDBOX_FIREWALL`.

7. **Start it with the launcher** (below): `scaffold sandbox up scaffold --runner sandbox`. It returns once the runner is online in scaffold; the first start clones the repository, installs and builds, so it takes a few minutes. Log in to Claude Code once if you work in it by hand (`docker exec -it -u node -w /workspace/scaffold scaffold-sandbox-scaffold claude`); the login is kept in a volume. Inside, `/mcp` should show `scaffold` connected over HTTP.

**By hand, without the launcher** (the way before RUN-10, kept until the launcher has made this sandbox on your machine): `cp sandbox/.env.example sandbox/.env` and fill it in (git-ignored), then

```
cd sandbox
docker compose up -d --build
docker compose logs -f dev          # wait for "sandbox: ready"
docker compose exec -u node -w /workspace/scaffold dev claude
```

and start the runner as "Run it" below says. The commands in the rest of this page are the compose ones; with the launcher, `docker compose exec -u node dev ...` is `docker exec -u node scaffold-sandbox-scaffold ...`.

## The launcher

`scaffold sandbox up | update | status | logs | down <name>` (RUN-10, decisions.md D69, D89, D98) makes a sandbox from its stored definition on the host that runs Docker, with the CLI's profile (`scaffold login`); the scaffold server never gets Docker access. Any definition works, not only this repo's:

- **`up <name> [--runner <name>] [--detach]`** fetches the definition, builds the image `scaffold-sandbox-<name>:v<version>` from it (`FROM` its `image`, a Debian-based one, then its `toolchain`: `gh`, `playwright-chromium`, npm packages as `@scope/name` or `npm:name`, a `postgres:<tag>` image started beside it as `postgres` with `SANDBOX_POSTGRES_URL`, and Debian packages), creates its network and volumes (`-workspace` with the clones, `-claude` with Claude Code's login, `-state` with the runner's state), issues the runner's agent token (`POST /api/tokens`, working for you; the runner is named by `--runner`, by default the definition's name), and starts the container with the secrets it names. Inside, the firewall allows the definition's `allowlist` plus the scaffold server's one port (a server on your machine's loopback is reached as `host.docker.internal`), bootstrap clones its repos into `/workspace/<repo>`, runs its `setup` in the first one (once, and again when the setup changes), and the runner starts from that checkout (`packages/scaffold-runner`; a repo without one leaves the container idle). `up` then waits until the runner is online in scaffold (`--detach` doesn't). Assign it spaces once: `scaffold runner assign <runner> <SPACE>`.
- **`update <name> [--file def.json]`** rebuilds from the definition's current version (`--file` applies the file first) and replaces the container, keeping its volumes and token.
- **`status <name>`** shows the container, the definition version it was made from against the stored one, and the runner. **`logs <name> [--follow] [--all]`** prints the container's output: the firewall, bootstrap, then the runner's lines.
- **`down <name>`** removes the containers and network and keeps the volumes and the token, so `up` starts it again where it was; **`--volumes`** also removes the volumes (the clones, the login: anything not pushed is lost) and revokes the runner's token.

The secrets reach the container through an env file written readable by you only and removed once it starts, never on a command line; the launcher keeps the runner's token and the running version in `~/.scaffold/sandboxes/<name>.json` (readable by you only).

## Everyday use

- **Open a shell:** `docker compose exec -u node -w /workspace/scaffold dev bash`
- **Run Claude Code without prompts** (only inside the sandbox): `claude --dangerously-skip-permissions`
- **Tests against Postgres:** the database is already running. `SCAFFOLD_TEST_DATABASE_URL=$SANDBOX_POSTGRES_URL npm test`. Don't start `compose.test.yaml`; there is no Docker inside.
- **Docker image builds:** there is no Docker inside, so CI's `docker` job builds the image on every PR. A task whose "Done when" asks for an image build counts that job as the check.
- **Storybook and story tests** (`packages/storybook/CLAUDE.md`): the image has Chromium in `/ms-playwright`, and `bootstrap.sh` adds the build for the main checkout's locked Playwright version at every start. A worktree whose branch locks another version runs `npx playwright install chromium` itself when the story tests say the browser is missing (the node user owns `/ms-playwright`, and the CDN is allowed). `STORYBOOK_DISABLE_TELEMETRY=1` is set (the firewall blocks it anyway). Each worktree runs its own Storybook: `npm run storybook -w @scaffold/storybook` takes 6006, or the next free port when another worktree has it, and the `tools` commands find the one started from their own worktree. Nothing in the container is published to your machine, so you don't browse a sandbox Storybook or open a `ui-review` page: agents attach screenshots of the changed stories to the task as evidence (`docs/task-workflow.md`), and stop their dev server before removing the worktree.
- **Allow another domain:** add it to `SANDBOX_EXTRA_DOMAINS` in `sandbox/.env`, then `docker compose up -d` to recreate the container. Re-running `sudo init-firewall.sh` inside refreshes addresses of the existing allowlist.
- **Firewall off for debugging:** `SANDBOX_FIREWALL=off docker compose up -d`. Don't run an unattended loop like that.
- **Token report:** `node sandbox/token-report.mjs` prints where this checkout's Claude Code sessions spent tokens: totals, a cost-weighted share by agent type, model and task, context sizes per turn, tool calls by category, and `/code-review` runs by the level asked for, the recipe their prompt ran and their reasoning effort (decisions.md D93). `--since 2026-12-05` (and `--until`) limits it to a run, so two runs can be compared; `--json` for the raw numbers; `--dir` for another project's transcripts. See [pipeline.md](pipeline.md) for what the numbers mean so far.
- **Agent conversations:** `sandbox/convo.sh` prints a Claude Code session one line per message (`[say]`) and tool call (`[tool]`): the most recent by default, or `sandbox/convo.sh <session-id>` (a prefix is enough; the run page and `list_runs` give each stage's session), with `-f` to follow it as it is written. From the host: `docker compose exec -u node dev sandbox/convo.sh -f`. Read-only: don't `claude --resume` a session the runner is still using.
- **Start over:** `docker compose down -v` removes the clone and the Claude login. Anything not pushed is lost.

## The runner

The runner (`packages/scaffold-runner`, [suite/runner.md](suite/runner.md) §5) replaces the build loop's coordinator session: a plain Node program that takes the released tasks (a `todo` status, D73) of the spaces assigned to it, one at a time, through prepare, build, check, review, follow-ups and hand-off, with a fresh Agent SDK agent for each build and review. Nothing it needs lives in its own memory: its runs and their stages are in scaffold, so it can be stopped and started at any point.

**Once:**

1. **Claude token.** On your machine, `claude setup-token` (a Pro, Max, Team or Enterprise plan), and put the token in `~/.scaffold/sandboxes/scaffold.env` (or `sandbox/.env` by hand) as `CLAUDE_CODE_OAUTH_TOKEN`. Don't set `ANTHROPIC_API_KEY`: it would take precedence. At every start `bootstrap.sh` writes the token to `~/.config/scaffold-runner/oauth-token` (mode 600), where the runner reads it, because Claude Code strips `CLAUDE_CODE_OAUTH_TOKEN` from the shells it starts. `CLAUDE_CODE_OAUTH_TOKEN_FILE` names another file; with no file, the runner falls back to the variable. Only the runner's agents get the token; it is never printed or logged.
2. **Register and assign.** The runner registers itself on its first start with the sandbox's tracker token (`SANDBOX_TASKER_TOKEN`, against `SANDBOX_TASKER_MCP_URL` without its `/mcp`). Then an admin assigns it spaces: `scaffold runner assign sandbox RUN` (or on the Runners page).
3. **Merge mode.** Each space's `runner_merges_prs` (Space settings, or `scaffold settings set`) decides the end of a run: off (the default) leaves a reviewed, mergeable PR for you with the task in review; on merges it once CI is green and the review's findings are resolved.

**Run it:** a sandbox made by `scaffold sandbox up` starts it already (its log is `scaffold sandbox logs <name> --follow`, `down` stops it). By hand, from the main checkout, which it pulls before every task (it must be on `main`):

```
docker compose exec -d -u node -w /workspace/scaffold -e SCAFFOLD_RUNNER_SANDBOX=scaffold dev sh -c 'node packages/scaffold-runner/dist/main.js >> /home/node/runner.log 2>&1'
docker compose exec -u node dev tail -f /home/node/runner.log
```

It logs one line per stage, never a token. Stop it with `pkill -INT -f scaffold-runner/dist/main.js`: it stops after the current step (an agent that is running is cut short, and the next start resumes its session). The run, its stages, usage and PR show on the runner's page and in the task's drawer; questions it parks on are `question` comments on the task (the worktree stays for you to look at), and moving the task back to To Do after answering starts a new attempt that builds on it. To ask for changes on a waiting PR, comment on the PR or the task and move the task back to To Do.

**Sandbox definition.** `sandbox/definition.json` describes this sandbox as a definition stored in scaffold (RUN-9, decisions.md D83): its repo, image, tools, setup, allowlist, the names of the secrets it needs and the runner settings below. Store it with `scaffold sandbox apply --file sandbox/definition.json` (an admin, signed in with `scaffold login`), and run the same command after changing the file (decisions.md D90): the first run creates the definition at version 1, later ones make the stored definition match the file exactly (a field or setting removed from the file goes back to its default, and an edit made in the web app is overwritten), move its version up by one and print what changed, or `unchanged`. The launcher builds from the stored definition; `sandbox/compose.yaml` and its Dockerfile are the by-hand way until it has made this sandbox on your machine, so keep the two in step while both exist. With `SCAFFOLD_RUNNER_SANDBOX` naming a stored definition (`scaffold` in the command above), the runner reads it at each registration (each start), takes eight of its settings from the definition's `runner_settings` (the table's third column; a setting left unset there is D76's default) and reports the definition's `version` as `sandbox_version`, shown on the runner's page (RUN-18). A `SCAFFOLD_RUNNER_*` variable that is set still wins over the definition, for local runs. If the definition can't be read (it isn't stored, the value isn't a valid definition name, or the server predates RUN-9), the runner logs it and registers without a version, on the variables and their defaults; only a transient error (unreachable, 5xx) makes it retry. A definition allows `concurrency` up to 10, but a runner works on at most 3 tasks (D76 (1), D84): a higher value is clamped to 3 with a logged warning, not refused, so the runner still starts.

**Settings** (environment variables, D76 (6); defaults from D76). A setting with a name in the third column comes from the sandbox definition named by `SCAFFOLD_RUNNER_SANDBOX` when that is stored, unless its variable is set; the rest come only from the environment:

| Variable | Default | Definition setting | What |
| --- | --- | --- | --- |
| `SCAFFOLD_RUNNER_NAME` | `sandbox` |  | the runner's name in scaffold |
| `SCAFFOLD_RUNNER_SANDBOX` | none |  | the sandbox definition it was made from: its settings are read from it and its version reported (RUN-18) |
| `SCAFFOLD_RUNNER_URL`, `SCAFFOLD_RUNNER_TOKEN` | from `SANDBOX_TASKER_MCP_URL`, `SANDBOX_TASKER_TOKEN` |  | the scaffold server and the runner's token |
| `SCAFFOLD_RUNNER_REPO` | the current directory |  | the main checkout |
| `SCAFFOLD_RUNNER_STATE_DIR` | `~/.local/state/scaffold-runner` |  | PR bodies and per-run notes |
| `SCAFFOLD_RUNNER_POLL_SECONDS` | `60` |  | the wait between polls when there is nothing to do |
| `SCAFFOLD_RUNNER_BUILD_MODEL`, `SCAFFOLD_RUNNER_REVIEW_MODEL` | `opus` | `build_model`, `review_model` | the agents' models (the latest Opus) |
| `SCAFFOLD_RUNNER_DECISION_MODEL` | `sonnet` | `decision_model` | decision agents' model (runner.md §6, D82) |
| `SCAFFOLD_RUNNER_REVIEW_EFFORT` | `auto` | `review_effort` | `auto`: `medium`, `high` when the diff touches storage, migrations, auth or permissions; a re-review is always `low` |
| `SCAFFOLD_RUNNER_RETRY_LIMIT` | `2` | `retry_limit` | follow-ups for findings, failing checks or red CI per hand-off before the task is parked |
| `SCAFFOLD_RUNNER_RUN_BUDGET_USD` | none | `run_budget_usd` | the most one run (an attempt at a task) may cost, in USD, before the task is parked with the numbers (D85); `none` keeps a definition's budget off |
| `SCAFFOLD_RUNNER_TASK_BUDGET_USD` | none | `task_budget_usd` | the most a task may cost over all its runs, in USD, before it is parked; raise it to let a parked task go on |
| `SCAFFOLD_RUNNER_LEASE_MINUTES` | `120` |  | the task's lease, renewed at every stage |
| `SCAFFOLD_RUNNER_CI_MINUTES` | `60` |  | how long to wait for CI |
| `SCAFFOLD_RUNNER_CONCURRENCY` | `1` | `concurrency` (clamped to 3) | tasks worked on at once, up to `3` (D84); a second task starts only when a decision agent says it won't touch the same files |
| `SCAFFOLD_RUNNER_BRIEFING` | `on` |  | `off` starts build agents without the task's briefing (RUN-8), to compare |

One task at a time unless the definition's `concurrency` or `SCAFFOLD_RUNNER_CONCURRENCY` says more (D76 (1), D84): then, before it claims a task beside one it is building, a decision agent says whether the two may run together (`parallel`) or the second waits until the first is handed off (`serialize`); tag a task `runs-alone` to keep everything else off while it runs (one that renames or moves packages). Judgment calls go to short-lived decision agents (runner.md §6, D82): a conflict with main, a disputed review finding, a blocked build or the retry limit; each decision is on the run, and only a `park` (or a reply that doesn't fit) parks the task with a `question` comment. The token report counts the runner's agents as `runner agent`, by task, so a run without a coordinator shows no `main session` share.

## After the loop merges

Your machine's checkout, your usual tracker server and its database are never touched by the sandbox. To pick up merged work: back up `~/.scaffold/tasker/tasker.db`, then `git pull`, `npm ci` (or `npm install`; needed whenever the pull adds or renames a workspace package, since only the install creates its `node_modules` link, and harmless otherwise), `npm run build`, and restart your tracker servers (and `/mcp` in Claude Code sessions on your machine). New migrations run on that restart.
