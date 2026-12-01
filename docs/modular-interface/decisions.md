# Decisions and open questions

Short ADR-style records. Add one when a task settles something; change the status of an old one rather than deleting it.

## Decided (2026-11-10, planning)

**D1. Model it on APEX: one command per panel, visible in the header.** Every view is addressable as a short string, which gives us deep links, saved screens and (later) a way for agents to say "look at this" for free. See research.md.

**D2. Our words are screen / panel / docked / floating / command, not screen / tile / buffer.** The UI should read naturally to someone who never played Prosperous Universe.

**D3. The engine is a separate package, `packages/modular-interface`, with no knowledge of tasks.** scaffold is meant to be a suite of tools; the next tool should get the same shell by registering its own commands. scaffold-web contributes only command definitions, panel content and a store implementation.

**D4. Build the layout engine ourselves (binary split tree + floating window list), to be confirmed by the spike MI-1.** Docking libraries are tab-group centric and own their chrome; our chrome *is* the command line. Fallback: wrap `dockview-react` behind the same state model if the spike finds the own engine too costly. `react-resizable-panels` may provide the splitter.

**D5. One `ShellState` document, changed by a pure reducer, serialized as JSON with a `version` field.** Makes persistence, migration, testing and later undo straightforward.

**D6. Panel ids are stable across dock/undock.** Popping out and docking moves the same `PanelState`, so content keeps its React state where possible (the content element is re-parented; we accept a remount if portals turn out to be needed, and panels must tolerate it anyway because screens reload).

**D7. Floating panels are global, not per screen.** As in APEX: they are the scratch space you carry between screens.

**D8. Docked panels minimize in place (to their header), floating panels minimize to the taskbar.** APEX only minimizes buffers; the person wants both.

**D9. Links carry a preferred target; modifier keys override.** Default `self`; lists of things prefer `float`; Ctrl/middle = float, Shift = split right, Alt = self. Right-click offers all targets.

**D10. Persistence is per actor, one document per app, stored by the server (tasker-core `layout` entity) with a localStorage fallback.** Saved views stay shared (they are team data); screens are personal.

**D11. Layout saves are exempt from the activity log.** The rule "every mutation writes an activity entry" exists for shared task data. A per-actor UI document saved on every drag would flood the log and make the web UI's activity poll refresh itself. The `LayoutService` documents the exemption in its header comment.

**D12. Filters live inside the panel's command, not in the URL.** `BOARD TASKER status=todo` is the whole state of that panel. The URL hash only carries `run=` for deep links and a translation of the old routes.

**D13. Adoption is behind a flag until parity, then the old `Workspace` is deleted.** No long-term maintenance of two shells.

## Open questions (settle in the task named, record the answer here)

**Q1 (MI-1 spike).** Own engine or `dockview-react`? Hand-written splitter or `react-resizable-panels`? Native pointer-event drags or `@dnd-kit`?

**Q2 (layout model task).** Does a `split` node hold exactly two children (binary, like react-mosaic) or n children with sizes (like a flex row)? Binary is simpler to reason about and serialize; n-ary gives even thirds without nested ratios. Start binary; revisit if "three equal columns" is a common complaint.

**Q3 (panel chrome task).** Does an empty panel show quick commands and recent commands, or only the input and suggestions? Lean towards input + suggestions + the last five commands run in this shell.

**Q4 (floating task).** Snap floating windows to each other / to edges? Not in the first version; note the demand.

**Q5 (screens task).** Can a docked panel appear on two screens at once (APEX says "any tile can appear on any screen")? Start with no: a panel belongs to one screen or floats. Duplicating a screen duplicates its panels (new ids, same commands).

**Q6 (persistence task).** Should the server store keep a history (last N documents) so a person can revert a bad layout? Start with one document plus the `corrupt` fallback; add history if asked.

**Q7 (tasker adoption).** Is the board's drag & drop between status columns compatible with header drags for docking? Both use pointer events; the panel header is the only drag handle for layout operations, so card drags inside the body must not bubble into it. Verify in the board command task.

**Q8 (small screens).** One panel at a time with a switcher, or stack the layout vertically? Decide with real content on a phone; the architecture doc assumes the switcher.

**Q9 (later).** Agent-driven UI: an MCP tool that lets an agent open a command in the person's shell (e.g. "show TASK TASKER-12 next to the PR review"). Needs a push channel or piggybacks on the activity poll. Not planned yet; the command model is what makes it cheap later.
