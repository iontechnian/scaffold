# diagram-mcp: notes for agents

The layout of `@scaffold/diagram-mcp`. Claude Code loads this file when you work in this package; the rules for the whole repo are in the root `CLAUDE.md`.

`packages/diagram-mcp/src/` (`@scaffold/diagram-mcp`, decisions.md D55), laid out like docs-mcp:

- `module.ts`: `diagramMcp`. The server lists it after `docsMcp` in `modules.ts`.
- `context.ts`: its `Services`: the platform's, Docs' and Diagram's, since a diagram is a doc.
- `instructions.ts`: Diagram's section: the format, reading diagrams before changing structure, keeping them current, linking code paths and tasks.
- `tools/diagrams.ts`:
  - `get_diagram`: outline by default as `ToolText`, or `json`, optionally one `node`, or `mermaid` (D56).
  - `create_diagram`: `diagrams.createDiagram` given Docs' `svc.services.docs`; `page` draws it for a page, which owns it (docs.md §10.4).
  - `edit_diagram`: `diagrams.applyOps`, returning the version and summary without the document.
- Diagram's HTTP routes are in scaffold-server: `routes/diagram.ts` (Diagram's group) registers `routes/diagram-create.ts`, `POST /api/diagrams` (`create_diagram`'s body, `page` included), and `routes/diagram-ops.ts`, `POST /api/diagrams/:doc/ops`, the web editor's ops (D58).
