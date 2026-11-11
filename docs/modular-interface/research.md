# Research

## 1. Prosperous Universe (APEX) interface

Prosperous Universe is a browser-based economy game whose entire UI ("APEX") is a configurable panel system. Sources: the APEX handbook (legacy tutorial "APEX overview", legacy tutorial "Commands", current tutorial "07 Interface guide") and the developers' devlogs (weeks 67 and 95, "When the UI is the game" on Game Developer / 80.lv). Fetched 2026-11-10; the current game may differ in details.

### What it is made of

- **Screens.** The main workspace. The person has several, switches between them via tabs at the top, creates new ones with an **ADD** button, and they are saved between sessions. Any tile can appear on any screen.
- **Tiles.** The fixed rectangles that make up a screen's layout. Operations, from the handbook:
  - **Resize** by dragging a tile's edge.
  - **Options** via an icon in the tile's top-right corner.
  - **Split** a tile horizontally or vertically; the new half is an empty tile.
  - **Delete** a tile; the adjacent tile expands automatically. You can also delete only a tile's *content*, leaving an empty tile.
  - **Fill** an empty tile by dragging another tile onto it.
- **Buffers.** Floating windows, not part of any screen's layout. They stay on top when switching screens. Opened empty with **NEW BFR** or **Ctrl+Space**. Filled by typing a command or by dragging content from another tile or buffer onto them. Can be closed or minimized; a **taskbar** at the bottom lists the open buffers.
- **Commands.** Every tile and buffer *is* a command. An empty tile shows a command line; typing a command fills the tile. The command stays visible next to the window title, so people learn commands by using the UI. `CMDS` lists all commands. The 2017 devlog says the design goal was to make commands prominent on tiles so that players learn them and can jump straight to content instead of clicking through links.
- **Links generate commands.** Clicking through the UI (open `MAP`, pick a system, click a planet) enters the matching command into the tile. Buttons such as "View Base" simply run `BS <id>`.
- **Quick commands sidebar.** A left bar of buttons (`BS`, `CONT`, `COM`, `CORP`, `CXL`, `FIN`, `FLT`, `INV`, `MAP`, `PROD`, `CMDS`); each also works as a typed command.
- **Navigation buttons inside tiles.** Many tiles have a row of buttons at the top linking to related tiles (other exchanges, your own orders).

### Command syntax

- Not case-sensitive for the command; arguments may be case-sensitive.
- Three forms: no parameter (`CMDS`), mandatory parameter (`MAT CUO`, `PROD <base>`), optional parameter (`BS` alone lists all bases, `BS <id>` opens one).
- Missing a mandatory parameter: the tile asks for it (`MAT` alone asks which material) or shows "illegal command".
- Codes are short mnemonics of varying length: `BS`, `BSL`, `PROD`, `WF`, `INVP`, `MS UV-351`, `PLI`, `MAT`.

### What we take from it

1. **One command per panel, always visible.** This is the core idea: it makes the UI teachable and makes every view addressable by a short string, which also makes deep links, screens and (later) agent instructions trivial to express.
2. **Empty panel = command line.** Splitting produces an empty panel ready to be filled.
3. **Splitting instead of free-form grids.** A binary split tree is simple to reason about, serialize and resize.
4. **Floating panels above the layout, persisting across screens, with a taskbar.**
5. **Links run commands,** into the same panel by default.
6. **Quick-command sidebar** that mirrors typed commands.

### What we change

- APEX does not minimize tiles, only buffers. We want both, so a docked panel minimizes to its header strip inside the layout.
- APEX has no explicit "pop out" / "dock" of the same panel. We add both directions (header buttons plus drag onto drop zones).
- APEX's command line has no autocompletion or inline help. We add suggestions, argument hints and error hints, since agents and newcomers both benefit.
- Our vocabulary is panel / screen / command (see README), not tile / buffer.

## 2. React layout libraries (surveyed 2026-11-10)

| Library | Version, licence | What it gives | Fit |
| --- | --- | --- | --- |
| `dockview-react` | 8.9.0, MIT (core); "Dockview Enterprise" is a paid superset | Zero-dependency docking manager: tabbed groups, drag & drop, **floating groups**, popout windows, `toJSON`/`fromJSON`, maximize, Gridview/Splitview/Paneview primitives, theming via CSS variables and theme classes. | Closest to the whole feature set. Its model is VS Code-like (groups of **tabs**), not APEX-like (one command per panel), so we would fight the tab model and its chrome. Styling control is partial. |
| `rc-dock` | 4.1.0, Apache-2.0 | IDE-style docking: dock, float, tab, popout to new window; controlled or uncontrolled layout. | Smaller and older; also tab-centric. |
| `flexlayout-react` | 0.11.1, MIT | Tabs, splitters, borders, drag & drop. | Tab-centric; floating support unclear; small adoption. |
| `react-resizable-panels` | 4.21.0, MIT | Only the splitter primitive: `PanelGroup`/`Panel`/`PanelResizeHandle`, nested, keyboard-accessible, persisted sizes. No floating, no DnD. | Good building block for the split tree if we build the rest ourselves. |
| `react-mosaic-component` | Blueprint's tiling window manager | Binary split tree with drag & drop of windows, very APEX-like model. | Depends on Blueprint and react-dnd; no floating windows; little recent movement. Its *data model* (binary tree of splits with percentages) is worth copying. |
| `@dnd-kit/core` | 6.3.1, MIT | Pointer/keyboard drag & drop primitives. | Candidate for header drags and drop zones if the native pointer-event approach gets hairy. |

### Recommendation (to be confirmed by the spike task MI-1)

Build the layout engine ourselves, as a small package, borrowing react-mosaic's tree model and optionally `react-resizable-panels` for the splitter. Reasons: the APEX model (one command per panel, empty panel shows a command line, docked ↔ floating of the same panel, minimize-in-place) does not map onto the tab-group model that every docking library is built around; the engine is a few hundred lines of pure functions plus a renderer; and full control of the chrome matters because the command line *is* the UI. `dockview-react` is the fallback if the spike shows the own engine costing more than two or three tasks' worth of effort: it would be wrapped so the rest of the design (commands, screens, persistence) is unchanged.

Sources:
- https://handbook.apex.prosperousuniverse.com/tutorials/legacy-tutorials/apex-overview/index.html
- http://handbook.apex.prosperousuniverse.com/tutorials/legacy-tutorials/commands/
- https://handbook.apex.prosperousuniverse.com/tutorials/current-tutorials/07-interface-guide/index.html
- https://www.moddb.com/news/development-log-week-95
- https://80.lv/articles/space-economy-simulation-ui-is-the-game/
- https://dockview.dev/docs/overview/introduction
- https://www.npmjs.com/package/rc-dock, https://www.npmjs.com/package/flexlayout-react, https://www.npmjs.com/package/react-resizable-panels
