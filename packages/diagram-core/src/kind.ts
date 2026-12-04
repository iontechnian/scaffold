import type { DocKind } from "@scaffold/docs-core";
import { diagramFragments } from "./links/diagram-fragments.js";
import { normalizeDiagramLinks } from "./services/document-links.js";
import { emptyDiagram, parseDiagram } from "./model/diagram.parse.js";
import { DIAGRAM_FORMAT, DIAGRAM_VERSION, type DiagramDocument } from "./model/diagram.types.js";
import { describeDiagramLinks, diagramLinks } from "./text/diagram-links.js";
import { diagramOutline } from "./text/outline.js";

/**
 * The `diagram` doc kind (docs/suite/diagram.md §1): a doc whose content is a diagram document as
 * JSON. Docs stores it (slug, tree position, version, activity, attachments); this kind checks it.
 * Content given to `create_doc` or `update_doc` is parsed, migrated and validated (`parseDiagram`),
 * and stored in its canonical form with defaults filled in, its node and edge links checked through
 * the link registry and stored stable as `edit_diagram`'s are (`storeLinks`, decisions.md D55); a
 * diagram created without content is empty. `get_doc` returns it as `document`, with its `outline`, the text `get_diagram` returns
 * (decisions.md D55), so an agent that opens a diagram with `get_doc` can read the outline rather
 * than the JSON. Links to one node or edge (`#node=api`) are checked against it.
 *
 * Registered through Docs' needs (`withNeeds(docsModule, { kinds: diagramDocKinds })`), so
 * docs-core never imports diagram-core (decisions.md D51).
 */
export const diagramKind: DocKind = {
  name: "diagram",
  viewer: "diagram",
  description: `A diagram: nodes, edges and groups, with their descriptions and links. Its content is a JSON document {"format": "${DIAGRAM_FORMAT}", "version": ${DIAGRAM_VERSION}, "nodes": [...], "edges": [...], "groups": [...]}.`,
  appendable: false,
  creatable: true,
  content(content) {
    return JSON.stringify(content === undefined ? emptyDiagram() : parseDiagram(content));
  },
  async storeLinks(content, context) {
    const doc = parseDiagram(content);
    const stored = await normalizeDiagramLinks(doc, context.links, context.db);
    return stored === doc ? content : JSON.stringify(stored);
  },
  async read(row, _view, context) {
    const content = row.content ?? "";
    const doc = readStored(content);
    if (doc instanceof Error) {
      return { size: content.length, content, content_problem: `${doc.message} Replace the content with update_doc to repair it.` };
    }
    const links = await describeDiagramLinks(diagramLinks(doc), context.links, context.db);
    const outline = diagramOutline(doc, { title: row.title, uri: context.uri, version: row.version }, links);
    return { size: content.length, outline, document: doc };
  },
  fragments(content) {
    const doc = readStored(content ?? "");
    return diagramFragments(doc instanceof Error ? null : doc);
  },
};

/** The kinds diagram-core adds to Docs: one list, passed as `DocsNeeds.kinds`. */
export const diagramDocKinds: readonly DocKind[] = [diagramKind];

/** A stored diagram, upgraded to the current version; the error when it can't be read (written by a newer server, say). */
function readStored(content: string): DiagramDocument | Error {
  try {
    return parseDiagram(content);
  } catch (e) {
    return e as Error;
  }
}
