import { createDocShape } from "@scaffold/docs-core";
import { z } from "zod";
import { DIAGRAM_ID_RULE } from "../model/diagram-id.js";
import { addEdgeOp, addGroupOp, addNodeOp } from "../ops/op.shapes.js";

/**
 * The read and create inputs of the diagram tools (diagram.md §5), shared by MCP and HTTP. Editing
 * takes `applyDiagramOpsShape` (`ops/op.shapes.ts`). Every field is described for agents.
 */

export const DIAGRAM_FORMATS = ["outline", "json"] as const;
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
    .describe('"outline" (default): compact text, groups with their nodes, then edges as `from -> to : label (kind)`; cheapest to read. "json": the document\'s nodes, edges and groups without the layout.'),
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
  collection: createDocShape.collection.describe('The docs collection to put it in: key (e.g. "arch") or id. list_docs lists them.'),
  title: z.string().min(1).max(300).describe('The diagram\'s title, e.g. "System overview". Its slug (doc://KEY/<slug>) is made from it unless `slug` is given.'),
  parent: createDocShape.parent,
  slug: createDocShape.slug,
  ...diagramContentShape,
};
const createDiagramObject = z.object(createDiagramShape);
export type CreateDiagramInput = z.input<typeof createDiagramObject>;
