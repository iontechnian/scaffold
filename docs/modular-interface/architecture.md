# Architecture

The intended design for the modular interface. It is a target, not a description of code that exists; tasks in the MI space build it piece by piece and may revise it (record revisions in [decisions.md](decisions.md)). Vocabulary is defined in [README.md](README.md).

## 1. Where the code lives

A new workspace package, **`packages/modular-interface`** (`@scaffold/modular-interface`), holds everything that is not specific to tasker: the layout engine, panel chrome, command model, floating panels, screens and persistence interfaces. It is a React library (peer dependencies `react`, `react-dom`; runtime dependency `zod` for argument schemas), compiled with `tsc` to `dist/` like `tasker-core`, ESM with `.js` relative imports, and tested with vitest (pure model code has unit tests; components get a few rendering tests with `@testing-library/react` only where behaviour is non-trivial). `scaffold-web` depends on it the way it depends on `tasker-core` today (`"@scaffold/modular-interface": "0.1.0"` in devDependencies, consumed from `dist`), so the root `npm run build` must build it before `scaffold-web`.

The repo rule applies: one file per unit, grouped by concern.

```
packages/modular-interface/src/
  layout/        layout.types.ts (Layout, SplitNode, LeafNode), layout.ops.ts (split, remove, replace, swap, resize),
                 layout.find.ts (path/parent/sibling lookups), layout.serialize.ts, LayoutView.tsx, Splitter.tsx
  panel/         panel.types.ts (PanelState, PanelId), PanelFrame.tsx (chrome around any panel), PanelHeader.tsx,
                 PanelHost.tsx (command -> component, error boundary), EmptyPanel.tsx, panel-api.ts (usePanelApi),
                 panel-link.ts (link intent + modifier-key rules)
  command/       command.types.ts (CommandDefinition, ParsedCommand), command.registry.ts, command.parse.ts
                 (tokenizer, name lookup, key=value options), command.format.ts (canonical string),
                 CommandLine.tsx, CommandSuggestions.tsx, builtin/cmds.tsx (CMDS), builtin/help.tsx (HELP)
  floating/      floating.types.ts, floating.ops.ts (open, move, resize, raise, minimize, clamp),
                 FloatingLayer.tsx, FloatingWindow.tsx, Taskbar.tsx, useWindowDrag.ts, useWindowResize.ts
  dnd/           drop-zones.ts (zone geometry), useHeaderDrag.ts, DropOverlay.tsx
  screen/        screen.types.ts, screen.ops.ts (add, rename, duplicate, remove, switch), ScreenTabs.tsx
  state/         shell.state.ts (ShellState), shell.reducer.ts, shell.actions.ts, shell.selectors.ts,
                 shell.migrate.ts (schema versions), ShellProvider.tsx, useShell.ts
  store/         screen-store.ts (ScreenStore interface), local-storage.store.ts, memory.store.ts, useAutosave.ts
  keys/          shortcuts.ts (registry + defaults), useShortcuts.ts
  shell/         Shell.tsx (composes layout, floating layer, taskbar, screen tabs), QuickCommands.tsx
  styles/        panel.css, layout.css, floating.css, taskbar.css, command-line.css, screens.css
  index.ts       public barrel
```

`scaffold-web` adds, next to its existing code (nothing in `modular-interface` knows about tasks):

```
packages/scaffold-web/src/
  commands/      one file per command (board.tsx, table.tsx, task.tsx, activity.tsx, view.tsx, space.tsx, ...),
                 index.ts registers them all (one line each)
  panels/        panel versions of existing views where the existing component can't be reused as-is
  ModularWorkspace.tsx   the shell for tasker (replaces Workspace.tsx once it reaches parity)
  store/layout-api.store.ts   ScreenStore over the server's /api/layout
  styles/modular.css     tasker-specific overrides; the package's CSS files are @imported by styles.css in cascade order
```

## 2. State model

One `ShellState` holds everything the UI needs to reconstruct itself. It is a plain JSON-serializable object, changed only through a reducer of pure actions, so saving, restoring and undo (later) are trivial.

```ts
type PanelId = string;            // "pnl_" + random, stable for the panel's lifetime, including across dock/undock

interface PanelState {
  id: PanelId;
  command: string | null;         // canonical command string, null = empty panel showing the command line
  minimized: boolean;             // docked: collapsed to its header; floating: in the taskbar only
  title?: string;                 // optional override of the command's computed title
}

type LayoutNode =
  | { kind: "leaf"; panel: PanelId }
  | { kind: "split"; direction: "row" | "column"; ratio: number /* 0..1, first child's share */; first: LayoutNode; second: LayoutNode };

interface Screen { id: string; name: string; root: LayoutNode; position: number }

interface FloatingPanel { panel: PanelId; x: number; y: number; width: number; height: number /* px, relative to the shell */ }

interface ShellState {
  version: 1;
  screens: Screen[];
  activeScreen: string;
  floating: FloatingPanel[];      // order = z-order, last on top; shared by every screen (APEX buffers)
  panels: Record<PanelId, PanelState>;
  focused: PanelId | null;        // where quick commands and shortcuts act
}
```

Rules the reducer enforces:

- Every leaf and every floating entry points at a panel in `panels`; every panel is referenced exactly once. `remove` deletes the panel too. The ops module has an `invariants(state)` check used by tests.
- A screen always has at least one leaf. Removing the last panel of a screen replaces it with a new empty panel.
- `ratio` is clamped so neither side goes below a minimum pixel size at render time; the stored value stays as the person set it.
- Floating positions are clamped into the shell's bounds on restore and on window resize (a panel's header must stay reachable).

## 3. Layout engine

`LayoutView` renders a `LayoutNode` recursively: a leaf renders a `PanelFrame`; a split renders its two children in a flex row or column with a `Splitter` between them. The splitter drags with pointer events (`setPointerCapture`), updates the ratio through the reducer with the pointer position relative to the split's bounding box, and is keyboard operable (arrow keys move it by 2%, Home/End to the min/max). `react-resizable-panels` may be used instead of a hand-written splitter if the spike (MI-1) prefers it; the layout *model* is ours either way.

Operations (all pure, in `layout.ops.ts`):

| Operation | Effect |
| --- | --- |
| `split(root, panel, direction)` | Replace the leaf with a split of `[existing, new empty panel]`, ratio 0.5. "Split right" is `row`, "split down" is `column`. |
| `remove(root, panel)` | Replace the parent split with the sibling; the sibling expands into the freed space. |
| `replace(root, panel, otherPanel)` | Used by "fill empty panel" and by docking: the leaf now shows another panel. |
| `swap(root, a, b)` | Two docked panels exchange places (drag a header onto another panel's centre). |
| `insert(root, target, panel, edge)` | Dock a panel next to a target leaf: split the target along the edge and put the panel on that side. Edge is `left | right | top | bottom`. |
| `resize(root, splitPath, ratio)` | Set a split's ratio. |

A **minimized docked panel** renders as its header only, at a fixed height (or width when its split is a row), and its splitter is disabled; the sibling takes the rest. Minimizing both children of a split minimizes the split itself from the parent's point of view. Restoring brings the stored ratio back.

**Maximize** is transient UI state (not persisted): the panel is rendered over the whole shell with its header showing a "restore" button; Esc restores.

## 4. Panels and their chrome

`PanelFrame` draws the same chrome for docked and floating panels so a panel looks identical when popped out:

- **Header**: the canonical command (monospace, clickable to edit it in the command line), the title computed by the command definition (e.g. "Tasker / Web UI"), then buttons: *split right*, *split down* (docked only), *pop out* (docked) or *dock* (floating), *minimize*, *maximize*, *clear* (empties the panel), *close* (removes it). The header is the drag handle for swapping/docking.
- **Body**: `PanelHost`, which looks the command up in the registry, parses the arguments and renders the definition's component inside an error boundary. Parsing errors or an unknown command render inside the body with the error's hint and the command line prefilled, so a stale command (a deleted space) degrades to an editable panel, never a crash.
- **Empty panel**: the command line, centred, with a list of suggestions (the registry's commands with their one-line summaries), recently used commands, and the quick commands.

`usePanelApi()` is the only way panel content talks to the shell:

```ts
interface PanelApi {
  id: PanelId;
  isFloating: boolean;
  focused: boolean;
  run(command: string, target?: RunTarget): void;   // "self" | "float" | "split-right" | "split-down"
  setTitle(title: string | undefined): void;       // e.g. the task's title once loaded
  close(): void;
  bounds: { width: number; height: number };        // for responsive content (narrow board -> fewer columns)
}
```

**Links run commands.** Anything clickable that navigates is a `<CommandLink command="TASK TASKER-12" prefer="float">`. It renders an anchor with the command in `data-command` (so it is inspectable and testable), and on click asks `panel-link.ts` for the target: the link's `prefer` by default; Ctrl/Cmd-click or middle-click forces `float`; Shift-click forces `split-right`; Alt-click forces `self`. The right-click menu offers the same four targets. Content that renders lists of related things (a board's cards) prefers `float`; content that drills down inside one thing (activity entry to its task) prefers `self`.

## 5. Command model

```ts
interface CommandDefinition<A> {
  name: string;                        // "TASK", upper-case, unique, matched case-insensitively
  aliases?: string[];                  // "T"
  summary: string;                     // one line for CMDS and suggestions
  usage: string;                       // "TASK <ref>" for help and errors
  args: ArgSpec<A>;                    // positional + key=value options, each with a zod schema and a description
  title: (args: A) => string;          // header title before content loads
  Component: React.ComponentType<{ args: A }>;
  suggest?: (partial: string, ctx: SuggestContext) => Promise<Suggestion[]>;   // argument completion (space keys, refs)
}
```

Grammar (`command.parse.ts`): whitespace-separated tokens, double quotes group a token (`BOARD TASKER list="Web UI"`), tokens containing `=` after the positionals are options, option values may be comma-separated lists. The name is case-insensitive; argument case is preserved and left to the schema. Parsing produces `{ definition, args }` or a `CommandError { message, hint }` whose hint names the usage line and the offending token. `command.format.ts` turns parsed args back into the canonical string (upper-case name, positionals, options sorted by name) so two spellings of the same command compare equal and the header always shows the same form.

The **registry** is a plain `Map` created by the app (`createCommandRegistry([...definitions])`) and provided through context, so tests register fake commands and scaffold-web registers its own set. Two built-ins ship with the package: `CMDS` (lists every command with its summary and usage; each row is a `CommandLink` that fills the panel) and `HELP <name>`.

The **command line** (`CommandLine.tsx`) is a single input: Enter runs, Esc cancels (restores the previous command in a non-empty panel), Up/Down walks the per-panel history and the suggestions, Tab accepts a suggestion. Suggestions come from the registry (names) and the definition's `suggest` (arguments). Errors show inline under the input, with the hint.

## 6. Floating panels and the taskbar

`FloatingLayer` renders `state.floating` in order inside an absolutely positioned layer over the layout (not over the sidebar or screen tabs, so those stay usable). `FloatingWindow` is a `PanelFrame` with a position and size, draggable by its header and resizable from its edges and corners (`useWindowDrag`, `useWindowResize`, pointer events with capture; the shell's bounding box clamps the result so at least the header stays visible). Pointer-down anywhere on a window raises it (moves it to the end of `floating`) and focuses it. New floating panels open centred over the focused panel, offset by 24px per already-open window so they cascade, with a default size of 560×420 or the size of the docked leaf they were popped out from.

The **taskbar** sits at the bottom of the shell and lists every floating panel as a button showing its command and title; a minimized panel's button is dimmed. Clicking restores and raises; middle-click or the ✕ closes. When nothing floats the taskbar collapses to a thin strip with the "new floating panel" button (`Ctrl+Space`, like APEX's NEW BFR), so the layout height doesn't jump.

**Pop out** (docked → floating): the layout `remove`s the leaf, the panel is appended to `floating` with the leaf's last rendered rectangle as its position and size. Holding Alt while popping out leaves an empty panel in place instead (the `replace` operation with a fresh empty panel).

**Dock** (floating → docked), two ways:

1. Drag the floating header over the layout. `DropOverlay` shows five zones over the panel under the pointer: centre (fill it if it's empty, otherwise swap places) and four edges (`insert` on that edge). The screen's outer edges are zones too (insert at the root). Dropping moves the panel out of `floating` and into the tree.
2. The header's *dock* button inserts it to the right of the focused docked panel (or fills it if empty).

Docked headers drag the same way to **rearrange** docked panels (swap on centre, insert on edges, fill on empty), and a docked header dropped outside any zone (on the taskbar, say) pops the panel out.

## 7. Screens

`ScreenTabs` sits above the layout: one tab per screen, drag to reorder, double-click to rename, a `+` to add a screen with one empty panel, and a menu with duplicate and delete (deleting the last screen recreates a fresh one). Switching screens swaps `activeScreen`; floating panels stay where they are (they are not part of any screen). `Ctrl+1..9` switches screens.

The default state, used when nothing is stored, is one screen named "Main" with one panel running the app's default command (for tasker, `BOARD <first space>` or `CMDS` when there are no spaces).

## 8. Persistence

```ts
interface ScreenStore {
  load(): Promise<unknown | null>;      // raw JSON, migrated by shell.migrate.ts before use
  save(state: ShellState): Promise<void>;
}
```

`useAutosave` debounces saves (500 ms after the last change, flushed on `pagehide`) and never saves transient state (maximize, drags in progress, command-line text). `shell.migrate.ts` upgrades older `version`s and validates the result with a zod schema; anything unparseable is kept under a `*.corrupt` key (local store) or logged (server store) and replaced by the default state, so a bad save can't lock the person out.

Two stores ship with the package: `memory.store.ts` (tests, Storybook-style demos) and `local-storage.store.ts` keyed by `<app>.<actorId>` (used while signed out of a token server, or as a fallback when the server store fails). scaffold-web adds `layout-api.store.ts` over a small per-actor API:

- A new entity in `tasker-core`, **`layout`** (`entities/layout/`): table `ui_layouts(actor_id text PK, app text, state text, version integer, updated_at text)`, one document per actor per app; `LayoutService.get()` and `.put(state)`; migration `0009_ui_layouts.ts`. **Layout saves do not write activity entries** (a deliberate exception to the "every mutation logs activity" rule: the document is a private per-actor preference, and logging it would make the web UI's activity poll refresh itself on every drag). This exception is recorded in [decisions.md](decisions.md).
- Routes `GET /api/layout` and `PUT /api/layout` in `scaffold-server/src/routes/layout.ts`, using `c.get("svc")` like every route; `scaffold-web/src/api/layout.ts`.
- No MCP tool: agents don't need it for now. If "agents propose screens" is ever built, it goes through the same service.

When the store load fails with `AuthRequired`, the existing sign-in flow handles it; any other failure falls back to the local store for the session and shows a non-blocking banner.

## 9. How scaffold-web adopts it

1. The package and its shell land first behind a flag: `ModularWorkspace` is rendered instead of `Workspace` when the hash route has `view=mi` or `localStorage["scaffold-tasker.ui"] === "modular"`. Both shells share `App.tsx` sign-in, the `api` layer and `useLiveTick`.
2. Existing views become **props-driven**: `Board`, `ListView`, `ActivityFeed`, `SpaceSettings` already take their data as props; `TaskDrawer` takes a `taskRef` but is styled as a fixed right-hand drawer and reads `overview` and `tick` from props. Each command component wraps one of them: it reads `overview` and the live tick from shell-level context (`OverviewProvider`, `LiveTickProvider`, added to the shell so panels don't each poll), loads its own data (`api.queryTasks`, `api.task`), and translates clicks into `panel.run(...)`. Filters move *inside* the board/table panels (the `FilterBar` renders in the panel body and edits the command's options, so the header reflects them and screens save them).
3. The sidebar becomes `QuickCommands`: the same spaces/lists/saved views tree, but clicking runs `BOARD KEY` / `VIEW name` in the focused panel (Ctrl-click: a floating panel), with the task counts it shows today.
4. Deep links: `#/run=<encoded command>` opens that command in a floating panel on load and is removed from the hash. The old routes (`#/view=space&space=TASKER&task=TASKER-12`) are translated to commands by `route-to-command.ts` so existing links, including those in agent comments, keep working.
5. Parity checklist before the flag flips: board with drag & drop, table, task detail with everything the drawer does, activity feed, space settings, saved views (open, save, update, rename, delete), new space/list dialogs, quick add, search, sign-in/out, small screens. Then `Workspace.tsx` and the route-bound hooks are deleted.

## 10. Styling, accessibility, small screens

- The package ships plain CSS files using the CSS variables scaffold-web defines (`--panel`, `--border`, `--accent`, `--radius`, ...). It documents the variables it reads so another app can theme it. Consumers `@import` the files in cascade order from their own `styles.css`, as scaffold-web does today. No CSS-in-JS.
- Every header button has an `aria-label`; the floating layer uses `role="dialog"` per window with `aria-labelledby` the header; docked panels are `role="region"`. Focus follows the focused panel; `F6` cycles panels, `Ctrl+Space` opens a floating panel, `Ctrl+Enter` focuses the focused panel's command line, Esc closes the command line, then the maximized state, then a floating panel.
- Below 760px (the existing small-screen breakpoint) the layout renders one panel at a time with a panel switcher, floating panels become full-screen sheets, and splitting is disabled. Screens stay available.

## 11. Testing

- `layout.ops`, `floating.ops`, `screen.ops`, `command.parse`, `command.format`, `shell.reducer`, `shell.migrate`: unit tests, including property-style checks that `invariants(state)` holds after random action sequences.
- `CommandLine`, `PanelHost` error paths, `DropOverlay` zone geometry: component tests.
- scaffold-web: the browser check described in TASKER-32/34 (same seeded database, compare key routes) extends to the modular shell with a scripted layout: split, pop out, dock, minimize, reload, confirm the state survives.
