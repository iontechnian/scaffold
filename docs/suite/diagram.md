# Diagram

**Status: built** (DIAG-1 to DIAG-8, 2026-12; DIAG-9 holds ideas, not planned). The current layout is in `packages/diagram-core/CLAUDE.md`, `packages/diagram-mcp/CLAUDE.md` and `packages/diagram-web/CLAUDE.md`; this note keeps the design and its reasons and isn't updated per task, so where it and the code disagree, the code and the package notes are right.

Diagram draws text nodes and arrows to explain a system: an architecture flow, a request path, a data pipeline. What sets it apart from a drawing tool is that every node and arrow carries meaning: a kind, a description, and links to the code, docs and tasks it stands for. A person builds the picture on a canvas in the web UI; an agent reads the same diagram as a structured model of the architecture, and can edit it too. Tasks in the **DIAG** space built it.

## 1. Where the code lives

A diagram is a doc of kind `diagram` (README vocabulary). Docs stores it, with its slug, tree position, activity and attachments. Diagram adds the model, the operations, layout, and the canvas.

```
packages/diagram-core/src/
  model/      diagram.types.ts (DiagramDocument, Node, Edge, Group, Layout), diagram.schema.ts (zod, versioned),
              diagram.validate.ts (ids unique, edges point at nodes, groups acyclic), diagram.migrate.ts
  ops/        op.types.ts, apply-ops.ts (pure: document + ops -> document or error), op.shapes.ts,
              diff-ops.ts (the ops from one document to another: undo, Auto-arrange)
  layout/     auto-layout.ts (elkjs, layered), place-new.ts (position only nodes without one)
  text/       outline.ts (the agent-readable text form), mermaid.import.ts, mermaid.export.ts
  kind.ts     the `diagram` doc kind for Docs' kind registry
  module.ts   diagramModule: registers the kind, the #node=/#edge= link resolver, the services
  services/   diagram.service.ts (get, create, applyOps on top of DocService)
packages/diagram-web/src/
  DiagramViewer.tsx (read-only canvas + inspector), DiagramCanvas.tsx (read-only React Flow), FocusOn.tsx,
  DiagramEditor.tsx (editing canvas + toolbar + editing inspector), useDeepLinkSelection.ts (shared by both),
  flow/ (to-flow.ts, positions.ts: absolute to parent-relative, edge-sides.ts), nodes/ (NodeCard, GroupFrame),
  edges/ (LabelledEdge, Waypoints, waypoint-path.ts), inspector/ (NodeInspector, EdgeInspector, GroupInspector, LinkList;
  edit/: NodeForm, EdgeForm, GroupForm, fields, LinkEditor, LinkPicker), toolbar/Toolbar.tsx,
  editor/ (editor-state.ts and useDiagramEditor.ts: local document + op queue + save; EditorCanvas.tsx; the ops the
  canvas makes: edit-ops.ts, move-ops.ts, frame-fit.ts, geometry.ts, new-id.ts; edit-context.ts, InlineLabel.tsx,
  useEditorKeys.ts), usePlacedDiagram.ts, fragment.ts, env.ts, styles/diagram.css
```

`diagram-core` has no database code of its own: diagrams are rows in Docs' `docs` table, with the JSON document in `content`. It reaches Docs through `needs` (platform.md §3). `diagram-web` is a React library consumed by the web app, built with `tsc` like the others; it imports diagram-core's code only from its browser-safe subpaths (`/layout`, `/layout/sizes`, `/model/id`, `/ops`), since the root reaches platform-core's database code (decisions.md D54, D58).

## 2. The document

Meaning and layout are kept apart in one JSON document. Agents read and write the meaning; the canvas writes the layout; neither has to touch the other's part.

```ts
interface DiagramDocument {
  format: "scaffold-diagram";
  version: 1;
  nodes: Node[];
  edges: Edge[];
  groups: Group[];
  layout: Layout;
}

interface Node {
  id: string;            // short, readable, unique in the diagram: "api", "web", "db". Agents choose them.
  label: string;         // shown on the node
  kind?: string;         // free text with suggestions: service, database, queue, ui, external, actor, process, note
  description?: string;  // markdown: what it is, what it owns, why it exists
  links?: string[];      // URIs (platform.md §5): file://packages/scaffold-server, doc://arch/auth, task://TASKER-40
  group?: string;        // the group it sits in
  tags?: string[];
}

interface Edge {
  id: string;
  from: string;          // node id
  to: string;            // node id
  label?: string;        // shown on the arrow: "HTTP /api", "writes", "publishes order.created"
  kind?: string;         // calls, reads, writes, publishes, depends_on, contains, flows_to
  description?: string;  // markdown
  links?: string[];
  bidirectional?: boolean;
}

interface Group {        // a frame around nodes: a package, a deployment, a trust boundary
  id: string; label: string; description?: string; parent?: string;
}

interface Layout {       // the canvas's part; agents never need to read it
  nodes: Record<string, { x: number; y: number; w?: number; h?: number; color?: string }>;
  groups: Record<string, { x: number; y: number; w: number; h: number }>;
  edges: Record<string, { points?: { x: number; y: number }[]; label_at?: number }>;
  viewport?: { x: number; y: number; zoom: number };
}
```

Validation rejects duplicate ids, edges to missing nodes, and group cycles. It does not reject a node missing from `layout`: that node gets placed (§4). The details (strict fields, the id rule, ids unique across nodes, edges and groups, layout entries for missing ids refused, how a diagram doc is stored and read) are in decisions.md D51.

## 3. Edits are operations

Agents and the canvas both change a diagram by sending a list of operations, applied atomically against the doc's `version`:

`add_node`, `update_node` (any fields, `null` clears), `remove_node` (also removes its edges), `add_edge`, `update_edge`, `remove_edge`, `add_group`, `update_group`, `remove_group` (members move to the parent group), `move` (layout only: node or group positions, sizes, edge points).

Why operations rather than "send the whole document": an agent adding three nodes shouldn't need to read and resend the layout, two editors touching different nodes shouldn't conflict, and the activity log can say what changed ("Added nodes Auth service, Token store; connected API to Auth service"). On a `version` mismatch the canvas fetches the latest, reapplies its pending ops, and only shows a conflict if an op now fails (for example the node it edits was removed).

`apply-ops.ts` is pure, shared by the server (authoritative) and the canvas (optimistic local apply).

Built in DIAG-2 (decisions.md D53): `DiagramService.applyOps` (`svc.services.diagrams`) reads and writes the doc through `DiagramDocsPort`, a port in Diagram's needs that docs-core's `DocsContentPort` implements, in one transaction; `describe-ops.ts` writes the activity summary. Between applying the ops and saving, the service runs `placeNew` (§4), so nodes and groups an agent adds come back with positions.

## 4. Layout

- Nodes an agent adds have no position. The server places them with `place-new.ts` (in `DiagramService.applyOps`, before saving): run ELK's layered algorithm with existing nodes pinned, and keep only the new nodes' positions, so the person's arrangement never moves under them.
- The canvas has an "Auto-arrange" action that runs the full layout, which the person can undo.
- `elkjs` runs in Node and the browser, so both sides lay out identically. It is a dependency of diagram-core only.
- Both are pure functions over a `DiagramDocument` (`placeNew`, `autoLayout`, async because ELK is). Coordinates are absolute top-left corners; sizes, the placement rules and what Auto-arrange keeps are in decisions.md D52.

## 5. What agents see

Three read forms through `get_diagram` (a diagram doc's `get_doc` returns the same):

- **outline** (default): a compact text form, cheap to read and easy to reason about.

  ```
  Diagram: System overview (doc://arch/system-overview), 6 nodes, 7 edges

  [group server] Server: the one Node process
    api (service): HTTP API. Hono routes, bearer auth. links: file://packages/scaffold-server
    mcp (service): MCP endpoint, stateless. links: file://packages/platform-mcp
  db (database): SQLite or Postgres. Kysely, dialect-neutral SQL.
  blobs (storage): File store for assets.
  web (ui): React app.

  web -> api : HTTP /api (calls)
  api -> db : reads/writes
  ...
  ```

  Descriptions longer than one line are cut to their first sentence; `node` returns one node in full with its edges.
- **json**: the document without `layout`.
- **mermaid**: a Mermaid flowchart, for pasting into a PR or a markdown page.

Write tools: `create_diagram` (title, collection, optional initial nodes and edges, or `mermaid` to import), `edit_diagram` (a list of ops, `expected_version`). Nodes are addressable as `doc://arch/system-overview#node=api`, so a task, a comment or another diagram can point at one, and the link registry can say whether it still exists.

The server instructions get a Diagram section: read a project's architecture diagrams before changing structure; when you change structure, update the diagram in the same PR's task; prefer adding `links` to code paths and tasks.

Built in DIAG-4 (decisions.md D55), in `packages/diagram-mcp`, with Mermaid from DIAG-5 (D56: the flowchart subset the import reads, what it keeps and refuses, and how the export writes what Mermaid has no syntax for): `get_diagram` (outline, json, `node`), `create_diagram` and `edit_diagram`. The outline's exact form is in `diagram-core/src/text/outline.ts`; each edge line also ends in its id (`[edge web-api]`). Links that ops set go through the link registry: an unknown scheme is refused, an existing object's link is stored in its stable form, and a link to something missing is kept and flagged "(missing)" when read.

## 6. The canvas (web UI)

Built on **React Flow** (`@xyflow/react`, MIT), which provides the pan/zoom canvas, node dragging, connection handles, selection, minimap and edge routing hooks. Everything specific to us is our components on top.

- **Viewing**: nodes as cards (label, kind badge, a dot when there's a description or links), groups as labelled frames, labelled arrows. Selecting a node or edge opens an inspector panel with its description rendered as markdown and its links resolved to titles (click to open the task, doc or file). A `#node=` (or `#edge=`) link opens the diagram with that node selected and centred, and the address follows the selection, so it can be copied as a deep link (built in DIAG-6, decisions.md D54).
- **Editing** (built in DIAG-7, decisions.md D58; the doc's Edit button): double-click the canvas to add a node; drag from a node's handle to another node to connect; double-click a label to edit in place; the inspector edits kind, description (markdown), links (a picker that searches tasks and docs, plus free-text file paths) and group; Delete removes; drag a node into a group frame to group it. Undo/redo over the local op history. Keyboard: arrows nudge, Ctrl+D duplicates. Arrows are React Flow's own routes; the person can add bends (waypoints) to one and drag them (Q8). Auto-arrange is one undoable edit.
- **Saving**: ops are batched and sent after a short idle delay (`POST /api/diagrams/:doc/ops`); a status shows saved, saving, conflict, or not saved. A save the server refuses for another reason (signed out, an op it rejects) stops saving and offers "Try again" and "Take the latest"; a network or server error is tried again after a growing delay. Done waits for the last save and goes back to viewing only once every edit is stored; leaving the page with unsaved edits asks first, and edits that couldn't be saved when the editor went away are reported (`editor-session.ts`). Two people editing at once each see the other's changes on the next save or poll, not live (live collaboration is an idea for later).
- Diagrams open from the Docs tree like any doc, and "New diagram" sits next to "New page". A markdown page can embed a diagram with `![](doc://arch/system-overview)`, rendered read-only, with a link to open it; a `#node=` on the link centres that node, and the same works in task descriptions and comments. `get_doc` on the page lists what it embeds under `embeds`, so an agent, which sees only the link, knows to read the diagram (built in DIAG-8, decisions.md D57). Composite pages (docs.md §10, decisions.md D100; page-owned diagrams built in DOCS-18) make such an embed a **diagram block** (diagram-core's `block.ts`, contributed as `DocsNeeds.blocks`). A page can own diagrams (`docs.owner_id`, created by `create_diagram` with `page`, or `POST /api/diagrams`), hidden from the tree and archived and deleted with the page. `get_doc` on the page shows each embedded diagram's counts and outline, and `search_docs` finds an owned diagram's labels as part of its page.

## 7. Testing

Pure tests for the schema, validation, every op (including removal cascades and group reparenting), the outline and Mermaid round trip (import then export keeps nodes, edges and labels), and `place-new` (existing positions never change). A service test applies ops with a stale version. The canvas gets a few rendering tests and a manual check in the browser for each editor task.
