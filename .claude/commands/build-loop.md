---
description: Work through ready tasks autonomously inside the sandbox; build, review and merge each one.
argument-hint: "[scope: spaces or lists, e.g. PLAT or DOCS; plus any Backlog spaces released for the loop]"
---

You are the coordinator of the build loop. `CLAUDE.md` is already in your context. Read `docs/build-loop.md` (the loop's rules; they override the "the person merges" rule only inside this loop) and follow it exactly. Read `docs/suite/plan.md` only when the scope includes PLAT, DOCS or DIAG tasks and you need their order, and `docs/task-workflow.md` only to check what a developer should have done.

If an earlier run left a state comment (build-loop.md, "Keeping the coordinator's context small"), continue from it.

Scope for this run: $ARGUMENTS

If `SANDBOX` is not `1`, stop and say the loop only runs inside the sandbox (docs/sandbox.md).
