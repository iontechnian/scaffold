# Plan

The MI space in scaffold-tasker holds one task per step below. Each task's description names the doc sections it relies on and ends with a "Done when" line; this page is the map. Tasks sit in Backlog until the person moves a phase to To Do. Dependencies are recorded on the tasks (`depends_on`), so `claim_task` in the MI space hands out the next ready step.

## Phases

**Phase 0: decide.** MI-1 (spike: own engine vs dockview-react). Everything after it assumes the own engine; if the spike picks dockview, MI-3/MI-5/MI-13/MI-16 shrink to wrappers and the docs are updated in that PR.

**Phase 1: foundation** (list *Foundation*). The package, the pure layout tree, the shell state and the renderer. All testable without a browser except the splitter.

| Ref | Task | Depends on |
| --- | --- | --- |
| MI-1 | Spike: layout engine build-vs-buy | |
| MI-2 | Create the `@scaffold/modular-interface` package | |
| MI-3 | Layout tree model and operations | MI-1, MI-2 |
| MI-4 | Shell state, reducer, actions and invariants | MI-3 |
| MI-5 | LayoutView and Splitter | MI-4 |

**Phase 2: commands and panels** (list *Commands & panels*). The APEX core: a panel is a command.

| Ref | Task | Depends on |
| --- | --- | --- |
| MI-6 | Command registry, parser and canonical formatter | MI-2 |
| MI-7 | Panel chrome: PanelFrame, PanelHeader, EmptyPanel | MI-4, MI-5 |
| MI-8 | Command line with suggestions, history, errors | MI-6, MI-7 |
| MI-9 | PanelHost and the panel API | MI-6, MI-7 |
| MI-10 | CommandLink and link targets | MI-9 |
| MI-11 | Built-in CMDS and HELP | MI-10 |
| MI-12 | Minimize and maximize for docked panels | MI-7, MI-9 |

**Phase 3: floating and docking** (list *Floating & docking*).

| Ref | Task | Depends on |
| --- | --- | --- |
| MI-13 | Floating layer and windows | MI-7, MI-9 |
| MI-14 | Taskbar and minimize for floating panels | MI-13 |
| MI-15 | Pop out and dock via the header | MI-13 |
| MI-16 | Drag & drop with drop zones | MI-15 |

**Phase 4: screens, persistence, shell** (list *Screens & persistence*). Ends with a self-contained demo app of the whole engine.

| Ref | Task | Depends on |
| --- | --- | --- |
| MI-17 | Screens: tabs and operations | MI-7 |
| MI-18 | ScreenStore, autosave, migration, localStorage | MI-4 |
| MI-19 | Keyboard shortcuts registry | MI-7 |
| MI-20 | Shell component and finished dev harness | MI-12, MI-14, MI-16, MI-17, MI-18, MI-19 |

**Phase 5: tasker adoption** (list *Tasker adoption*). The engine meets real content.

| Ref | Task | Depends on |
| --- | --- | --- |
| MI-21 | `layout` entity in tasker-core, routes, web API, server store | MI-18 |
| MI-22 | ModularWorkspace behind a flag, providers, quick-commands sidebar | MI-20, MI-21 |
| MI-23 | BOARD and TABLE commands | MI-22 |
| MI-24 | TASK command | MI-22 |
| MI-25 | ACT, VIEW, SPACE, SPACES, FIND, MINE, ALL | MI-23 |
| MI-26 | Deep links and classic-route translation | MI-25 |
| MI-27 | Parity check, flip the default, delete the classic shell | MI-24, MI-26 |

**Phase 6: polish** (list *Polish & ideas*), any time after MI-20.

| Ref | Task | Depends on |
| --- | --- | --- |
| MI-28 | Theming: CSS variables, dark mode, density | MI-20 |
| MI-29 | Accessibility pass | MI-20 |
| MI-30 | Small screens | MI-20 |

**Ideas, not planned:** MI-31 (agents open panels in the person's shell), MI-32 (snapping, undo/redo, pop-out browser windows, team screens).

## Parallelism

Once MI-7 lands, three agents can work at once: one on the command stack (MI-8 → MI-10 → MI-11), one on floating (MI-13 → MI-14/MI-15 → MI-16), one on screens/persistence/keys (MI-17, MI-18, MI-19). MI-12 fits anywhere after MI-9. In phase 5, MI-23 and MI-24 are independent after MI-22.

## Rough size

Phases 1–4 are the engine: about 20 tasks, each a day or less for an agent, with the harness as the review surface. Phase 5 is where surprises live (the board's drag & drop inside a draggable panel, the drawer's assumptions about width, filters moving into commands); budget it as the same again. Treat the numbers as a shape, not a commitment.

## When this plan changes

Update the tables here and the task descriptions together. If a task is split or dropped, note it in the task's comments and here, so the two never disagree about what MI-n means.
