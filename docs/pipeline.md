# The build pipeline: spending fewer tokens, then moving it into scaffold

The sandbox build loop ([build-loop.md](build-loop.md), [sandbox.md](sandbox.md)) works, but it spends a lot of tokens. This note records where they go (measured on 2026-12-04), what to change, and how the loop could become part of scaffold. Tasks: the *Sandbox & pipeline* list in the `SCAFF` space (SCAFF-16 to SCAFF-29); phase 3 moved to the `RUN` space ([suite/runner.md](suite/runner.md)).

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
| SCAFF-20 | The developer runs `/code-review medium` on its own diff before the PR and fixes findings while its context is warm (dropped in the loop and the runner by SCAFF-34: §4) | 2 |
| RUN-2 (was SCAFF-21; phase 2) | `scripts/task/start`, `check`, `ship`: the routine steps as scripts with short output | 3 |
| SCAFF-22 (phase 2) | A compact response for Tasker's write tools: mostly there since TASKER-42/43 (`detail`); adds the lease, claim_task's open checklist items and add_comment's option (decisions.md D94) | 5 |
| SCAFF-23 (phase 2) | `claim_task` refuses unknown arguments | 7 |

Model choice is the largest single lever (a smaller model costs a fraction per token) but trades against quality, so SCAFF-19 makes it a per-task opt-in to compare with the report, not a default.

## 3. Phase 3: the pipeline as part of scaffold

Moved to its own space and design note: [suite/runner.md](suite/runner.md) (the `RUN` space, decisions D69 to D76). A runner program in each sandbox replaces the LLM coordinator; sandboxes are made by a host launcher from definitions stored in scaffold; spaces are assigned to sandboxes, and scaffold shows runners and runs. SCAFF-21 and SCAFF-24 to SCAFF-28 became RUN-2, RUN-1, RUN-4, RUN-5, RUN-8 and RUN-7/RUN-12.

## 4. Review levels: what `medium` runs (SCAFF-34)

In the GH run (2026-12-09), 31 of 34 review agents had a prompt that said "high effort" although every call asked for `medium`. The cause is in `/code-review` itself (decisions.md D93): it has recipes for `low`, `high`, `xhigh` and `max`, and `medium` gets high's (4 inline angles for bugs and CLAUDE.md conventions, dedup, no verify step, up to 10 findings), with its agent at medium reasoning effort. The level argument was read correctly; the "high" in the prompt is the recipe's name. This was the same on Opus and Sonnet, on Claude Code 2.1.333 and 2.1.353, and with the level typed out in a fresh session.

| Level asked | Recipe | Reasoning | Turns per review (sandbox, to 2026-12-09) |
| --- | --- | --- | --- |
| `low` | 1 diff pass, bugs only, ≤4 findings | low | 7 (mostly re-reviews) |
| `medium` | high's | medium | 24 |
| `high` | high's | high | 36 |

`medium` stays the first-review level: it is high's coverage at about two thirds of high's cost, while `low` would drop the conventions angle and cap findings at 4. What changed is the number of reviews. In the GH run every task got two `medium` reviews: the developer's own (8.3% of the run) and the coordinator's on the PR (10.5%). The coordinator's still found real problems after the developer's, so the independent review stays and the developer's goes in the loop, as the runner already does (D81 (3)). `sandbox/token-report.mjs` now has a table of `/code-review` runs by the level asked for, the recipe run and the reasoning effort, so the next run can confirm it.
