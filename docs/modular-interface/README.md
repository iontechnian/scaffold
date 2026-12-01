# Modular Interface (MI)

A long-term goal for scaffold's web UIs: a workspace built from **panels** that the person splits, floats, docks, minimizes and arranges, where every panel shows whatever a **command** tells it to show. The model is Prosperous Universe's APEX interface (see [research.md](research.md)): tiles on a screen, floating buffers on top, one command per tile.

Nothing here is being built yet. These documents hold the context that the tasks in the **MI** space of scaffold-tasker need, so that any agent or person can pick one up months from now without re-deriving the design. Read this file first, then the one the task points at.

| File | What it holds |
| --- | --- |
| [research.md](research.md) | How APEX does it, what we take from it, and the survey of React layout libraries. |
| [architecture.md](architecture.md) | The intended design: package layout, layout tree, panel lifecycle, command model, floating panels, screens, persistence, how scaffold-web adopts it. |
| [commands.md](commands.md) | The proposed command set for scaffold-tasker (`BOARD TASKER`, `TASK TASKER-12`, ...). |
| [decisions.md](decisions.md) | Decisions taken so far, with reasons, and the open questions each phase must settle. |
| [plan.md](plan.md) | The phases, how the MI tasks map onto them, and the order to build them in. |

## Vocabulary

Use these words in code, tasks and UI text. They are deliberately not APEX's words (tile, buffer) so the UI reads naturally to someone who has never played the game.

- **Screen**: a named, saved arrangement of panels. The person can have several and switch between them. (APEX: screen.)
- **Layout**: the split tree of a screen: nested horizontal/vertical splits whose leaves are panels.
- **Panel**: one rectangle that shows the result of one command. A panel is either **docked** (a leaf of the layout) or **floating** (a window above the layout). (APEX: tile and buffer.)
- **Command**: a short text instruction like `TASK TASKER-12` that resolves to a registered **command definition** (a name, an argument schema and a React component). Every panel has exactly one command, or none (an **empty panel**, which shows the command line).
- **Command line**: the input where a command is typed: shown in an empty panel, and reachable from any panel's header to replace its command.
- **Taskbar**: the strip at the bottom listing floating panels, including minimized ones.
- **Minimize**: a floating panel minimizes to the taskbar. A docked panel minimizes to its header bar inside the layout, and its sibling takes the space.
- **Pop out / dock**: moving a panel between docked and floating.
- **Quick commands**: the sidebar buttons that run a command (open a board, a saved view, the activity feed) in the focused panel or a new floating panel.

## Scope

In scope for MI: the layout engine and panel chrome as a reusable package, the command model, floating panels and taskbar, screens and their persistence (local and per-actor on the server), and converting scaffold-web's existing views into panels behind a shell that eventually replaces the current `Workspace`.

Out of scope until the above exists: pop-out to separate browser windows, agent-driven UI (an agent opening a panel in the person's browser), multi-user shared screens, and touch-first gestures. They are listed as ideas in [plan.md](plan.md).

## Working on an MI task

The MI space follows the same workflow as TASKER: `docs/task-workflow.md`, one branch and worktree per task, PR for review. Code lives in the new `packages/modular-interface` package plus `packages/scaffold-web`; see [architecture.md](architecture.md) for where each piece goes. When a task changes a decision in [decisions.md](decisions.md), update the document in the same PR.
