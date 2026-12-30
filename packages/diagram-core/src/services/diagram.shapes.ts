import { createDocShape } from "@scaffold/docs-core";
import { z } from "zod";
import { DIAGRAM_ID_RULE } from "../model/diagram-id.js";
import { addEdgeOp, addGroupOp, addNodeOp } from "../ops/op.shapes.js";
import { MAX_MERMAID } from "../text/mermaid.import.js";

/**
 * The read and create inputs of the diagram tools (diagram.md §5), shared by MCP and HTTP. Editing
 * takes `applyDiagramOpsShape` (`ops/op.shapes.ts`). Every field is described for agents.
 */

export const DIAGRAM_FORMATS = ["outline", "json", "mermaid"] as const;
export type DiagramFormat = (typeof DIAGRAM_FORMATS)[number];

const diagramRef = z
  .string()
  .min(1)
  .describe('The diagram: its link ("doc://arch/system-overview" or "doc://doc_..."), "arch/system-overview", or its id ("doc_..."). A link ending in #node=<id> reads that node, as `node` does.');

export const getDiagramShape = {
  doc: diagramRef,
  format: z
    .enum(DIAGRAM_FORMATS)
    .optional()
    .describe('"outline" (default): compact text, groups with their nodes, then edges as `from -> to : label (kind)`; cheapest to read. "json": the document\'s nodes, edges and groups without the layout. "mermaid": a Mermaid flowchart (nodes, edges, labels, groups as subgraphs; kinds, descriptions and links as %% comments), for pasting into a PR or a markdown page; not with `node`.'),
  node: z
    .string()
    .min(1)
    .max(64)
    .optional()
    .describe(`One node's id: return that node in full (whole description, links with their titles, edges in and out) instead of the whole diagram. ${DIAGRAM_ID_RULE}`),
};
const getDiagramObject = z.object(getDiagramShape);
export type GetDiagramInput = z.input<typeof getDiagramObject>;

/** An initial node, edge or group: the add op's fields without `op`. */
const initialNode = addNodeOp.omit({ op: true });
const initialEdge = addEdgeOp.omit({ op: true });
const initialGroup = addGroupOp.omit({ op: true });

/** What the diagram starts with: the parts of `createDiagramShape` that `DiagramService.newContent` takes. */
export const diagramContentShape = {
  groups: z.array(initialGroup).max(500).optional().describe("Groups to start with: frames around nodes (a package, a deployment, a trust boundary). Put a node in one with the node's `group`."),
  nodes: z.array(initialNode).max(500).optional().describe("Nodes to start with. Ids are short and readable (\"api\", \"db\"); they are placed on the canvas for you."),
  edges: z.array(initialEdge).max(500).optional().describe("Edges to start with, between the nodes above by id."),
};
const diagramContentObject = z.object(diagramContentShape);
export type DiagramContentInput = z.input<typeof diagramContentObject>;

export const createDiagramShape = {
  collection: createDocShape.collection
    .optional()
    .describe('The docs collection to put a standalone diagram in: key (e.g. "arch") or id. list_docs lists them. Required unless `page` is given; not with `page`.'),
  page: z
    .string()
    .min(1)
    .optional()
    .describe(
      'Draw the diagram for this markdown page (its link, "doc://arch/auth-design", or "doc_..."): the page owns it, so it is hidden from the doc tree, listed on the page (get_doc\'s `diagrams`), and archived, restored and deleted with the page. Its embed is appended to the page unless `embed` is false. Not with `collection`, `parent` or `slug`, which come from the page.',
    ),
  embed: z.boolean().optional().describe("With `page`: false creates the diagram without appending its embed to the page; put the returned `embed` in the page yourself with update_doc. Default true."),
  expected_version: z
    .number()
    .int()
    .optional()
    .describe("With `page`: the page's version (get_doc's `version`); CONFLICT if the page changed since, and nothing is created. The answer's `page_version` is its new version."),
  title: z.string().min(1).max(300).describe('The diagram\'s title, e.g. "System overview". Its slug (doc://KEY/<slug>) is made from it unless `slug` is given; with `page`, from the page\'s slug and the title ("auth-design-token-flow").'),
  parent: createDocShape.parent,
  slug: createDocShape.slug,
  ...diagramContentShape,
  mermaid: z
    .string()
    .min(1)
    .max(MAX_MERMAID)
    .optional()
    .describe(
      'Instead of groups, nodes and edges: a Mermaid flowchart to import ("flowchart TD" or "graph LR", nodes with labels and shapes, edges with labels, subgraphs as groups, %% comments). A cylinder [(...)] becomes kind database; styling lines (classDef, style, click, ...) are refused, naming the line. Set kinds, descriptions and links afterwards with edit_diagram.',
    ),
};
const createDiagramObject = z.object(createDiagramShape);
export type CreateDiagramInput = z.input<typeof createDiagramObject>;
