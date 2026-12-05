# diagram-mcp: notes for agents

The layout of `@scaffold/diagram-mcp`. Claude Code loads this file when you work in this package; the rules for the whole repo are in the root `CLAUDE.md`.

`packages/diagram-mcp/src/` (`@scaffold/diagram-mcp`, decisions.md D55): laid out like docs-mcp. `module.ts` (`diagramMcp`), `context.ts` (its `Services`: the platform's, Docs' and Diagram's, since a diagram is a doc), `instructions.ts` (Diagram's section: the format, reading diagrams before changing structure, keeping them current, linking code paths and tasks) and `tools/diagrams.ts` (`get_diagram`, outline by default as `ToolText`, or `json`, optionally one `node`, or `mermaid` (D56); `create_diagram`, `diagrams.createDiagram` given Docs' `svc.services.docs`; `edit_diagram`, `diagrams.applyOps`, returning the version and summary without the document). The server lists it after `docsMcp` in `modules.ts`. No HTTP routes yet.
