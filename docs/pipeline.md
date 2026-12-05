# The build pipeline: spending fewer tokens, then moving it into scaffold

The sandbox build loop ([build-loop.md](build-loop.md), [sandbox.md](sandbox.md)) works, but it spends a lot of tokens. This note records where they go (measured on 2026-12-04), what to change, and how the loop could become part of scaffold. Tasks: the *Sandbox & pipeline* list in the `SCAFF` space (SCAFF-16 to SCAFF-29).

## 1. Where the tokens go

Measured from all 236 transcripts in the sandbox's Claude volume (runs from 2026-12-01 to 2026-12-04, 61 tasks, all on Opus): about 1.66B cache-read tokens, 53M cache-write tokens, 11M output tokens, 14k turns. Every turn re-sends the whole conversation, so **cost is roughly turns × context size**. Shares below weight cache reads at 0.1, cache writes at 1.25 and output at 5, relative to plain input.

| Who | Sessions | Avg context per turn | Share of cost |
| --- | --- | --- | --- |
| `developer` agents | 119 (61 tasks) | 123k (starts at 44k, ends at ~143k) | 71% |
| Coordinator (`/build-loop`) | 7 | 158k, 250 to 480 turns each | 15% |
| `/code-review` subagents | 110 | 82k | 14% |

What drives it:

1. **A 44k starting context, paid on every turn.** The root `CLAUDE.md` is 49KB (~12k tokens) and loads automatically into every agent; `developer.md` and the `/build-loop` command also tell agents to read it in full, so it is often in context twice. Worse, task worktrees sit inside the main checkout (`.worktrees/<REF>`): a session started in the main checkout loads the root `CLAUDE.md`, and the first file it touches in the worktree also loads the worktree's copy as a nested `CLAUDE.md`, so every developer carries it twice regardless. Most of it is package layout an agent needs only in that package.
2. **Follow-up builds.** 44 of 61 tasks needed at least one, 12 needed two or more. They come from review findings (typically 4 to 10 real issues per PR) and from merge conflicts after parallel merges, mostly in `CLAUDE.md` and `decisions.md`. Each follow-up starts cold and re-reads docs and code.
3. **Routine steps as agent turns.** About a quarter of developer tool calls are git, gh, install, build, tests and the smoke test (~2,300 calls). Their output is already short; the cost is that each is a turn late in a session, when the context is largest.
4. **Doc reads.** `task-workflow.md` was read 120 times, `decisions.md` (149KB) grepped or sliced 343 times, and developers read `build-loop.md` 58 times though they don't need it.
5. **Write tools return the whole task.** `update_task` averages ~3k characters per call, `claim_task` ~4k, `release_task` ~10k.
6. **The coordinator is an LLM doing mostly fixed steps** (pick, start, wait for CI, merge, close) at a 158k context, and it writes long developer prompts by hand that restate the workflow.
7. **A footgun.** Coordinator prompts had to warn that a wrong parameter name makes `claim_task` claim an unrelated task (MI-1): an unknown argument is dropped and the call becomes "claim the best ready task".

MCP tool definitions are not a significant cost: Claude Code defers them and agents load them with ToolSearch.

## 2. Phases 1 and 2: cheaper runs of the same loop

Phase 1 changes only docs and configuration; phase 2 adds scripts and a small tracker change. Measure each with the token report (SCAFF-16) on a loop run before and after.

| Task | Change | Addresses |
| --- | --- | --- |
| SCAFF-16 | `sandbox/token-report.mjs`: this section's numbers, repeatable, `--since` | measuring |
| SCAFF-17 | Root `CLAUDE.md` keeps the rules; each package's layout moves to `packages/<pkg>/CLAUDE.md`, loaded only when an agent works there; no "read it in full" | 1, 2 (conflicts) |
| SCAFF-29 | `claudeMdExcludes` skips a worktree's copy of the root `CLAUDE.md` (measured: one read in a worktree added ~21k tokens of context without it, ~0.7k with it) | 1 |
| SCAFF-18 | `decisions.md` becomes an index; one file per decision and question | 2 (conflicts), 4 |
| SCAFF-19 | Coordinator: background CI waits, review at medium by default, short templated developer prompts, per-task model (`model:sonnet` tag), restart with a handover on long runs | 4, 6 |
| SCAFF-20 | The developer runs `/code-review medium` on its own diff before the PR and fixes findings while its context is warm | 2 |
| SCAFF-21 (phase 2) | `scripts/task/start`, `check`, `ship`: the routine steps as scripts with short output | 3 |
| SCAFF-22 (phase 2) | A `brief` response for Tasker's write tools | 5 |
| SCAFF-23 (phase 2) | `claim_task` refuses unknown arguments | 7 |

Model choice is the largest single lever (a smaller model costs a fraction per token) but trades against quality, so SCAFF-19 makes it a per-task opt-in to compare with the report, not a default.

## 3. Phase 3: the pipeline as part of scaffold

The loop's control flow is fixed rules, so it need not be an LLM. Outline, to be settled by SCAFF-24:

- **A runner instead of the coordinator.** It picks ready tasks and walks each through stages: *prepare* (script), *build* (a fresh agent, `claude -p` with a focused prompt), *check* (script), *review* (a fresh agent that didn't write the code), *merge* (script, behind gates: CI green, findings resolved, evidence when the space requires it). Retry limits and "stop and ask the person" are build-loop.md's rules as code. Each agent starts with a small context and ends with its stage.
- **Runs in the tracker.** A run per task build, with stages, attempts, status, session id, and tokens and cost per stage (from `claude -p --output-format json`), linked to the task. The web UI shows them on the task and in a pipeline view, with budgets per task and per run (SCAFF-25, SCAFF-28).
- **The runner lives in the sandbox.** Agents with permission prompts off stay in the container; the scaffold server on the person's machine stores state and shows it but never starts agents. The runner talks to the tracker over its HTTP API with the sandbox's token (SCAFF-26).
- **Briefings.** Scaffold assembles what a build agent needs up front: the task, the decisions and docs it links, files that related tasks touched, open PRs on the same files. That replaces much of the exploration agents do now (SCAFF-27).

Open points for SCAFF-24: a `pipeline` module with its own tables or an entity in Tasker (lean: a module, linking to `task://`); `claude -p` or the Agent SDK, and auth with the person's Claude login; what happens when a budget is hit (lean: park the task with a `question` comment, like the retry limit).
