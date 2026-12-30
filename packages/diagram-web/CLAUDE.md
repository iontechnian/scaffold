# diagram-web: notes for agents

The layout of `@scaffold/diagram-web`. Claude Code loads this file when you work in this package; the rules for the whole repo are in the root `CLAUDE.md`.

`packages/diagram-web/src/` (`@scaffold/diagram-web`, decisions.md D54): Diagram's React components on React Flow (`@xyflow/react`), built with `tsc` and bundled by the web app. It imports diagram-core's code only from the browser-safe subpaths (types from the root with `import type`; `test/browser-safe.test.ts` checks).

## Viewer

- `DiagramViewer.tsx`: the canvas plus the inspector beside it; selection, deep-link focus.
- `DiagramCanvas.tsx`: read-only React Flow: cards, frames, arrows, minimap, controls.
- `FocusOn.tsx`: fits or centres the view once React Flow has started.
- `usePlacedDiagram.ts`: runs `placeNew`, loaded lazily, when something has no position.
- `after-layout.ts`: `afterLayout`: runs a function two animation frames on, once React Flow knows the stage's new size, so centring after the inspector opens uses the narrower stage.
- `flow/`:
  - `to-flow.ts`: a document to React Flow's nodes and edges.
  - `positions.ts`: `toFlowPosition`, the one absolute to parent-relative conversion.
  - `edge-sides.ts`, `needs-placement.ts`, `flow-types.ts`.
  - `overlay-placement.ts`: the current document with the last placement's positions while a newer one is placed, so the editor builds its ops from the current document.
- `nodes/`: `NodeCard`, `GroupFrame`, `SideHandles`.
- `edges/LabelledEdge.tsx`.
- `inspector/`: `Inspector` picks `NodeInspector`, `EdgeInspector` or `GroupInspector`; `parts.tsx`, `LinkList.tsx`, `describe-links.ts`.
- `env.ts`: `DiagramEnv`: what the app supplies, its markdown and link table.
- `selection.ts`.
- `fragment.ts`: `#node=`/`#edge=` to a selection and back; also the `./fragment` subpath, for the app's link table.
- `styles/diagram.css`: exported as `@scaffold/diagram-web/diagram.css`, imported by the web app's `styles.css`; it brings React Flow's styles.
- `embed/`: a diagram embedded in a page (`DiagramEmbed`, sized by `embed-size.ts`, the app's own caption controls in `actions`; styles `@scaffold/diagram-web/embed.css`; D57).

## Editor (decisions.md D58)

- `DiagramEditor.tsx`: the editing canvas, toolbar and inspector forms; the deep-link selection it shares with the viewer is `useDeepLinkSelection.ts`.
- `editor/`:
  - `editor-state.ts`: the local document, the op queue, undo and redo, saves and conflict replay, pure.
  - `editor-session.ts`: `EditorSession`, that state with the save timer, retries with back-off, refusals that stop saving, `finish` (what the doc's Done awaits through `DiagramEditorHandle`) and `close`; outside React so it is tested with fake timers.
  - `useDiagramEditor.ts`: the session bound to React with the app's `DiagramSaver`.
  - `arrange-ops.ts`: Auto-arrange's moves against the document when the layout returns.
  - `EditorCanvas.tsx`.
  - The ops the canvas makes, pure: `edit-ops.ts`, `move-ops.ts` (drops and nudges, group membership), `frame-fit.ts`, `geometry.ts`, `new-id.ts`.
  - `edit-context.ts` and `canvas-editing.ts`: what nodes, frames and arrows may do while editing.
  - `InlineLabel.tsx`, `useEditorKeys.ts`.
- `inspector/edit/`: `EditInspector` picks `NodeForm`, `EdgeForm` or `GroupForm`; `fields.tsx`, `LinkEditor`, `LinkPicker`.
  - `ArrowList.tsx`: a node's arrows, each naming the node at its other end; a click selects the arrow.
  - `form-props.ts`: `FormProps`, what every editing inspector gets; `orNull`, `groupOptions`.
- `toolbar/Toolbar.tsx`.
- `edges/Waypoints.tsx` with `waypoint-path.ts`: an arrow's bends (Q8).

## Stories

- A change to how a component looks follows the Storybook steps in `packages/scaffold-web/CLAUDE.md` (`/component-docs`, `/write-stories`, story tests, a screenshot).
- Its story is a `<Component>.stories.tsx` beside it (`DiagramViewer.stories.tsx`, `DiagramEditor.stories.tsx`, `DiagramCanvas.stories.tsx`, `embed/DiagramEmbed.stories.tsx`; `FocusOn` renders nothing, so it has none, as its comment says), using `test/fixtures.ts` and `src/stories/story-env.tsx` (`storyEnv`, `memorySaver`).
- Both are excluded from this package's `tsconfig.json`, so they stay out of `dist`; see `packages/storybook/CLAUDE.md`.
