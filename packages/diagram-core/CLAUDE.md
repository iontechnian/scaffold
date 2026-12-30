# diagram-core: notes for agents

The layout of `@scaffold/diagram-core`. Claude Code loads this file when you work in this package; the rules for the whole repo are in the root `CLAUDE.md`.

`packages/diagram-core/src/` (`@scaffold/diagram-core`, Diagram as a module; see [docs/suite/diagram.md](docs/suite/diagram.md) and decisions.md D51). A diagram is a doc of kind `diagram` stored by Docs, so the package has no tables or migrations.

## Model and kind

- `model/`:
  - `diagram.types.ts`: `DiagramDocument` and its parts, `DIAGRAM_FORMAT`, `DIAGRAM_VERSION`.
  - `diagram-id.ts`: the id rule.
  - `diagram.schema.ts`: the zod schema, strict, version 1.
  - `diagram.validate.ts`: `validateDiagram`: unique ids, edges to existing nodes, existing and acyclic groups, layout only for existing ids, hints naming the id.
  - `diagram.migrate.ts`: `migrateDiagram`: format and version checks, one upgrade step per version.
  - `diagram.parse.ts`: `parseDiagram` (JSON text to a checked document), `emptyDiagram`, `MAX_DIAGRAM`.
- `kind.ts`: `diagramKind` and `diagramDocKinds`, the list the composition passes as Docs' `kinds` need (docs-core never imports diagram-core).
  - Content is checked by `parseDiagram` and stored canonical; its node and edge links are checked and stored stable through `storeLinks`, which Docs runs in the write's transaction.
  - `get_doc` returns `document` and its `outline`; a kind's `read` gets a `DocReadContext` with the link registry and may be async (D55).
- `block.ts`: `diagramBlockKind` and `diagramBlockKinds`, the `diagram` block kind (an embed of a diagram in a page, docs.md §10) the composition passes as Docs' `blocks` need: resolved to title, link, `owned`, counts and the outline cut to `BLOCK_OUTLINE_CHARS`; `searchText` (labels and descriptions) for `search_docs` over a page's owned diagrams.
- `links/diagram-fragments.ts`: the `#node=`/`#edge=` fragments of `doc://` links, which Docs' resolver calls through the kind.

## Ops (decisions.md D53)

- `ops/op.types.ts`: the edit operations.
- `ops/op.shapes.ts`: zod, built from the document's field schemas.
- `ops/apply-ops.ts`: `applyOps`, pure, shared with the canvas.
- `ops/diff-ops.ts`: `diffOps`: the ops from one document to another, for the editor's undo and Auto-arrange (D58).
- `ops/describe-ops.ts`: the activity summary, by label.

## Text: what agents read (D55)

- `text/outline.ts`: `diagramOutline`, `nodeOutline`, pure.
- `text/diagram-json.ts`: the document without layout, links readable.
- `text/diagram-links.ts`: `describeDiagramLinks`, one registry read per scheme.
- Mermaid (D56):
  - `text/mermaid.import.ts`: `importMermaid`, the flowchart subset, refusing anything else by line; with `mermaid-statements.ts`, `mermaid-links.ts`, `mermaid-shapes.ts` and `mermaid-text.ts`. `createDiagram` feeds it through `newContent`.
  - `text/mermaid.export.ts`: `diagramMermaid`, `get_diagram`'s `format: "mermaid"`.

## Services and module

- `services/diagram.service.ts`: `DiagramService`, `svc.services.diagrams`:
  - `getDiagram`.
  - `createDiagram`: content from `newContent`, the doc from Docs' `createDoc`, passed in as a `DiagramDocCreator` (`diagram-doc-creator.port.ts`); with `page`, `createOwnedDoc` (the page owns it and gets its embed, docs.md §10.4).
  - `applyOps`, which runs `placeNew` on the result before saving.
- `services/diagram.shapes.ts`: `getDiagramShape`, `createDiagramShape`.
- `services/stable-links.ts`: `stableLinks`: links checked through the registry, stored stable, missing ones kept, duplicates dropped; used by `op-links.ts` (`normalizeOpLinks`, for ops) and `document-links.ts` (`normalizeDiagramLinks`, for content written whole).
- `services/diagram-docs.port.ts`: `DiagramDocsPort`, what Diagram needs from Docs, in `needs.ts`; docs-core's `DocsContentPort` implements it.
- `container.ts`: `createDiagramServices`.
- `module.ts`: `diagramModule`, loaded in `scaffold-server/src/modules.ts` as `withNeeds(diagramModule, { docs: new DocsContentPort() })`, with `diagramMcp` as its MCP part.

## Layout (decisions.md D52)

`layout/` holds layout as pure async functions over a `DiagramDocument`, for the server and the canvas alike:

- `place-new.ts`: `placeNew`: positions what the layout lacks without moving anything. With:
  - `placement-units.ts`: the new nodes and all-new groups it places.
  - `group-tree.ts`: `GroupTree`.
  - `free-spot.ts`: the nearest spot clear of obstacles, or the cheapest nearby.
  - `frame-growth.ts`: `frameGrowthCost`: what growing a unit's frames would newly cover.
- `auto-layout.ts`: `autoLayout`, Auto-arrange.
- `elk-graph.ts`: `elkLayout`: the document as an ELK graph, laid out, as absolute boxes.
- `elk.ts`: the one ELK engine, `elkjs/lib/elk.bundled.js`.
- `layout-sizes.ts`: `nodeSize` and the padding and gap constants.
- `rect.ts`.
- The browser imports diagram-core only through its subpath exports, never the root, which reaches platform-core's database code (decisions.md D54, D58): `@scaffold/diagram-core/layout`, `/layout/sizes`, `/model/id` for `DIAGRAM_ID`, and `/ops` for the ops, `applyOps` and `diffOps`.
