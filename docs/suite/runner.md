# Runners and sandboxes

Scaffold as the entry point for getting planned work built. A space is assigned a **sandbox**, a container made from a definition (repos, setup, allowlist, required secrets). The **runner** inside it pulls the space's released tasks, builds, reviews and merges them, and calls a short-lived **decision agent** only when judgment is needed. Scaffold stores and shows sandboxes, runners and runs; a **host launcher**, a separate tool, makes the containers. Tasks: the `RUN` space. Decisions: D69 to D71; open questions Q12 to Q14, settled by RUN-1.

This replaces the LLM build-loop coordinator ([../build-loop.md](../build-loop.md)) and takes over phase 3 of [../pipeline.md](../pipeline.md).

## Why

The GH run (2026-12-09, 17 tasks, measured with `sandbox/token-report.mjs`) showed what a long-lived coordinator costs:

- **Mostly fixed steps.** Its tool calls were git, gh and CI waits (73), agent launches (39), messages to developers (20) and tracker updates (28). It spent 11% of the run at 187k average context to decide things like "CI is green, so merge".
- **Stale context.** It started 6 seconds before its own `git pull`, so its command text, settings, and the root `CLAUDE.md` that 51 of its 55 subagents got were the old ones. The slimmed `CLAUDE.md` (SCAFF-17) never reached the run.
- **No natural end.** One session ran 18 hours to a 300k context. A restart from a state comment was possible but left to the person to suggest.

A program does the fixed steps for free, pulls before every task, and starts every agent new with a small context.

## 1. The pieces

```
  person / planner agent
          |  plan, release, answer questions
          v
  +------------------- scaffold server (host) --------------------+
  |  tasks, spaces   runners + assignment   runs, stages, usage   |
  |  sandbox definitions (phase 2)          web UI: runner pages  |
  +---------------------------------------------------------------+
          ^  HTTP, outbound from the sandbox only (D70)
          |
  +------ sandbox (container, made by the launcher, D69) ---------+
  |  runner (Node) --> prepare/check/ship scripts (RUN-2)          |
  |     |---------> build agent    (claude, fresh per task)        |
  |     |---------> review agent   (claude, fresh, didn't build)   |
  |     '---------> decision agent (claude, one case, JSON reply)  |
  |  repos, worktrees, Postgres for tests, firewall allowlist      |
  +---------------------------------------------------------------+
          ^
  host launcher: `scaffold-sandbox up <name>` (RUN-10); holds the secrets
```

## 2. Sandboxes: definition and instance

A **sandbox definition** (RUN-9; admin-only, HTTP and CLI, not MCP) holds:

- the repos to clone: by default those of the spaces assigned to it (a space has one repo, D64);
- setup commands (`npm ci && npm run build`), and the base image or toolchain;
- the firewall allowlist;
- the secrets it needs, **by name only**; values stay with the launcher (§8);
- runner settings: how many tasks at once, default model, review effort, retry limit, budgets (RUN-12).

A **sandbox instance** is a running container made from a definition. It holds the runner, the clones and worktrees, a Postgres for tests and a Claude login. Today's `sandbox/` folder becomes the first definition.

## 3. The host launcher

A separate tool, installable on whatever host a sandbox should run on (D69): `scaffold-sandbox up | down | status | logs | update <name>`. It fetches the definition from scaffold, builds the container and volumes, injects the secrets it holds, issues the runner's scaffold token, and starts the runner.

The scaffold server never gets Docker access: that would make it root on the host, and it would put agents with permission prompts off one hop from the person's machine. In phase 3 the launcher can also run as a daemon that polls scaffold for requested actions, so a sandbox can be started from the web UI with the connection still going outward from the launcher (RUN-13).

## 4. Spaces, release and hand-off

- **Assignment.** An admin assigns spaces to a runner (RUN-3). A runner works only in its spaces.
- **Release.** A task is available to a runner only once released. Today that is free text in the `/build-loop` prompt ("GH is released"). It becomes data; its form (a status, a release action on a space, list or milestone, or both) is Q13.
- **Claiming.** The runner claims released ready tasks with the leases scaffold already has (`claim_task`). If a sandbox dies, its leases run out and the tasks are free again, so no other coordination is needed.
- **Questions.** Anything that needs the person becomes a `question` comment, and the task moves to review. Scaffold is the one place to answer them, from any sandbox.

## 5. The runner

A plain Node program in its own package, running in the sandbox (RUN-5). Per task it is a state machine:

| Stage | Done by | Moves on when |
| --- | --- | --- |
| prepare | `git pull`, then `scripts/task/start` (RUN-2) | worktree built |
| build | a new build agent with a short prompt and a briefing (RUN-8) | the agent reports a pushed branch |
| check | `scripts/task/check`, then `gh` waits for CI | green; red goes to follow-up |
| review | a new review agent that didn't write the code, at the effort the settings name, findings as JSON | no findings left; otherwise follow-up |
| follow-up | the **same** build session resumed with the findings or failing checks | back to check |
| merge | `scripts/task/ship` and `gh pr merge`, behind the gates | merged, task closed |

- **Gates:** CI green, review findings resolved or deferred, evidence present when the space requires it (D46).
- **Retry limits:** build-loop.md's rules as code. Past the limit, the task is parked with a `question` comment.
- **Every agent starts after the pull.** Agents always load the current `CLAUDE.md`, settings and docs, which avoids the GH run's stale context.
- **Restarts.** The runner keeps nothing it can't rebuild: its open runs are in scaffold (§7), so after a restart it reads them back and carries on.
- **Before decision agents exist.** Each judgment call (§6) parks the task with a `question` comment until RUN-6 lands.

## 6. Decision agents

Where the coordinator really used judgment, the runner starts one short-lived agent (RUN-6). It gets only the case and must reply in a fixed JSON schema, which the runner validates before acting:

| Decision point | Gets | Replies one of |
| --- | --- | --- |
| merge conflict a rebase can't resolve | task, both diffs, the conflict | `resolve` (it fixes it in the worktree), `park` |
| a review finding marked disputed or out of scope | task, finding, diff | `follow_up`, `defer` (new task), `dismiss` |
| a task much bigger than described, or a build stuck after N tries | task, run history | `split` (tasks to create), `park` |
| two ready tasks likely to touch the same files | both tasks, files each touched before | `serialize`, `parallel` |

An invalid reply is treated as `park`. Each decision is recorded on the run, with its tokens.

## 7. Runs in the tracker, and what scaffold shows

- **Runner** (RUN-3): name, version, the definition it was made from, last heartbeat (shown as online or offline), its spaces.
- **Run** (RUN-4): one per task attempt. It records its stages, attempt number, status, agent session ids, tokens and cost per stage, the PR, and the decisions taken. It links to `task://`. Whether it is a module with its own tables or an entity in Tasker is Q14 (lean: a `runner` module).
- **Web UI** (RUN-7): a runner page (status, spaces, current work, open questions) and a task's runs in the task drawer. Budgets per task, per run and across sandboxes come later (RUN-12), since all sandboxes share one Claude account's limits.

## 8. Credentials and trust

- **Scaffold token.** One agent token per runner. Single user for now (D69), so it is an ordinary agent token. Limiting a token to its runner's spaces waits for RUN-11.
- **Secrets.** The GitHub token, the Claude login and any other secrets stay on the launcher's host and are injected when the container starts. Scaffold only records which ones a definition needs.
- **Direction.** Every connection goes outward from the sandbox or the launcher to scaffold (D70). Scaffold never connects into a sandbox and never starts an agent.
- **Containment.** Agents with permission prompts off stay inside the container behind its allowlist, as today (D20).

## 9. Phases and tasks

| Phase | Tasks | Result |
| --- | --- | --- |
| 1. One runner | RUN-1 design, RUN-2 task scripts, RUN-3 runners and release, RUN-4 runs, RUN-5 the runner, RUN-6 decision agents, RUN-7 web UI, RUN-8 briefings | today's sandbox runs without a coordinator session, visible in scaffold |
| 2. Sandboxes from scaffold | RUN-9 definitions, RUN-10 host launcher, RUN-11 several sandboxes and scoped tokens, RUN-12 budgets | any project's sandbox made from scaffold with one command |
| 3. Scaffold as the entry point | RUN-13 launcher daemon, RUN-14 plan, release and route | plan and release in scaffold; sandboxes do the rest |

Start with RUN-1 and RUN-2 (RUN-2 needs no design and helps today's loop as well).

## 10. Open points for RUN-1

- **Q12:** how the runner starts agents: `claude -p` (`--output-format json` for usage, `--resume` for follow-ups) or the Agent SDK; and how the Claude login works for each sandbox.
- **Q13:** how a task is released to a runner.
- **Q14:** where runners, runs and stages live (lean: a `runner` module).
- The runner's settings and their defaults: concurrency, model, review effort, retry limits.
- Which docs the build agent's prompt names, so its first turns stay small.
