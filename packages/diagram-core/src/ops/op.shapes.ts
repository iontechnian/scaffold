import { z } from "zod";
import { DIAGRAM_ID_RULE } from "../model/diagram-id.js";
import { diagramFieldSchemas as f } from "../model/diagram.schema.js";
import type { DiagramOp } from "./op.types.js";

/**
 * The zod shapes of the diagram operations (`op.types.ts`), shared by the agent tool (DIAG-4), the
 * HTTP route and `applyOps`, which parses what it is given with them. Each field reuses the
 * document's own field schema (`diagramFieldSchemas`), so an op accepts exactly what the document
 * stores, and every field is described for agents. Objects are strict: a misspelt field is refused.
 */

/** At most this many ops in one call. */
export const MAX_DIAGRAM_OPS = 500;

const opId = (what: string) => f.id.describe(`The ${what}'s id. ${DIAGRAM_ID_RULE}`);
const newId = (what: string) => f.id.describe(`The new ${what}'s id: short, readable and unique across the diagram's nodes, edges and groups. ${DIAGRAM_ID_RULE}`);
const clears = "null clears it.";

const nodeLabel = f.label.describe("Shown on the node.");
const nodeKind = f.kind.describe("What it is: service, database, queue, ui, external, actor, process, note, or your own word.");
const description = f.description.describe("Markdown: what it is, what it owns, why it exists.");
const links = f.links.describe('Links to what it stands for: "file://packages/scaffold-server", "doc://arch/auth", "task://TASKER-40", "https://...".');
const nodeGroup = f.id.describe("The id of the group it sits in.");
const tags = f.tags.describe("Short tags.");
const edgeLabel = z.string().trim().max(200).describe('Shown on the arrow: "HTTP /api", "writes", "publishes order.created". Blank means none.');
const edgeKind = f.kind.describe("What the arrow means: calls, reads, writes, publishes, depends_on, contains, flows_to, or your own word.");
const bidirectional = z.boolean().describe("true for an arrow both ways.");
const groupLabel = f.label.describe("Shown on the group's frame.");
const groupParent = f.id.describe("The id of the group it sits in.");

export const addNodeOp = z.strictObject({
  op: z.literal("add_node").describe("Add a node. It has no position yet; the canvas and the server place it."),
  id: newId("node"),
  label: nodeLabel,
  kind: nodeKind.optional(),
  description: description.optional(),
  links: links.optional(),
  group: nodeGroup.optional(),
  tags: tags.optional(),
});

export const updateNodeOp = z.strictObject({
  op: z.literal("update_node").describe("Change a node's fields; fields left out stay as they are, null clears one."),
  id: opId("node"),
  label: nodeLabel.optional(),
  kind: nodeKind.nullable().optional().describe(`${nodeKind.description} ${clears}`),
  description: description.nullable().optional().describe(`${description.description} ${clears}`),
  links: links.nullable().optional().describe(`Replaces all its links. ${clears}`),
  group: nodeGroup.nullable().optional().describe("Move it into this group, or null to take it out of its group."),
  tags: tags.nullable().optional().describe(`Replaces all its tags. ${clears}`),
});

export const removeNodeOp = z.strictObject({
  op: z.literal("remove_node").describe("Remove a node and every edge to or from it."),
  id: opId("node"),
});

export const addEdgeOp = z.strictObject({
  op: z.literal("add_edge").describe("Add an arrow from one node to another."),
  id: newId("edge"),
  from: f.id.describe("The id of the node it starts at."),
  to: f.id.describe("The id of the node it points to."),
  label: edgeLabel.optional(),
  kind: edgeKind.optional(),
  description: f.description.optional().describe("Markdown: what flows along it and why."),
  links: links.optional(),
  bidirectional: bidirectional.optional(),
});

export const updateEdgeOp = z.strictObject({
  op: z.literal("update_edge").describe("Change an edge's fields; fields left out stay as they are, null clears one. Changing from or to drops its routed points."),
  id: opId("edge"),
  from: f.id.optional().describe("Start it at this node instead."),
  to: f.id.optional().describe("Point it at this node instead."),
  label: edgeLabel.nullable().optional().describe(`${edgeLabel.description} ${clears}`),
  kind: edgeKind.nullable().optional().describe(`${edgeKind.description} ${clears}`),
  description: f.description.nullable().optional().describe(`Markdown: what flows along it and why. ${clears}`),
  links: links.nullable().optional().describe(`Replaces all its links. ${clears}`),
  bidirectional: bidirectional.nullable().optional().describe(`true for an arrow both ways. ${clears}`),
});

export const removeEdgeOp = z.strictObject({
  op: z.literal("remove_edge").describe("Remove an edge."),
  id: opId("edge"),
});

export const addGroupOp = z.strictObject({
  op: z.literal("add_group").describe("Add a group: a frame around nodes (a package, a deployment, a trust boundary). Put nodes in it with their `group`."),
  id: newId("group"),
  label: groupLabel,
  description: f.description.optional().describe("Markdown: what the group is."),
  parent: groupParent.optional(),
});

export const updateGroupOp = z.strictObject({
  op: z.literal("update_group").describe("Change a group's fields; fields left out stay as they are, null clears one."),
  id: opId("group"),
  label: groupLabel.optional(),
  description: f.description.nullable().optional().describe(`Markdown: what the group is. ${clears}`),
  parent: groupParent.nullable().optional().describe("Move it into this group, or null to make it top-level."),
});

export const removeGroupOp = z.strictObject({
  op: z.literal("remove_group").describe("Remove a group. Its nodes and groups move to its parent group (to the top level when it has none)."),
  id: opId("group"),
});

const size = (what: string) => f.size.nullable().optional().describe(`${what} in canvas units. Nodes: null clears it (back to the default size). Groups always have one.`);

export const moveOp = z.strictObject({
  op: z.literal("move").describe("Layout only: place or resize a node or group, colour a node, or route an edge. Agents rarely need it: new nodes are placed for them."),
  id: f.id.describe("The id of the node, group or edge. Give only the fields that fit it."),
  x: f.coord.optional().describe("Node or group: left edge, in canvas units. Required the first time it is placed."),
  y: f.coord.optional().describe("Node or group: top edge, in canvas units. Required the first time it is placed."),
  w: size("Node or group: width"),
  h: size("Node or group: height"),
  color: f.color.nullable().optional().describe(`Node only: its colour, e.g. "#4f7cff". ${clears}`),
  points: z.array(f.point).max(200).nullable().optional().describe(`Edge only: the points it is routed through, in canvas units. ${clears}`),
  label_at: z.number().min(0).max(1).nullable().optional().describe(`Edge only: where its label sits along it, 0 (start) to 1 (end). ${clears}`),
});

/** One op, picked by `op`. */
export const diagramOpSchema = z.discriminatedUnion("op", [addNodeOp, updateNodeOp, removeNodeOp, addEdgeOp, updateEdgeOp, removeEdgeOp, addGroupOp, updateGroupOp, removeGroupOp, moveOp]);

/** A list of ops, applied in order and all or nothing. */
export const diagramOpsSchema = z
  .array(diagramOpSchema)
  .min(1)
  .max(MAX_DIAGRAM_OPS)
  .describe(
    "The edits, applied in order and all or nothing: add_node, update_node, remove_node (also removes its edges), add_edge, update_edge, remove_edge, add_group, update_group, remove_group (its members move to its parent), move (layout only). In update ops, null clears a field.",
  );

/** `DiagramService.applyOps`' input: the diagram, its ops and the version they were made against. */
export const applyDiagramOpsShape = {
  doc: z
    .string()
    .min(1)
    .describe('The diagram: its link ("doc://arch/system-overview" or "doc://doc_..."), "arch/system-overview", or its id ("doc_...").'),
  ops: diagramOpsSchema,
  expected_version: z
    .number()
    .int()
    .positive()
    .optional()
    .describe("The diagram's version you read. If it has changed since, nothing is applied and CONFLICT says to re-read it. Omit to apply to whatever is current; ops on ids that no longer exist still fail."),
};
const applyDiagramOpsObject = z.object(applyDiagramOpsShape);
export type ApplyDiagramOpsInput = z.input<typeof applyDiagramOpsObject>;

// The shapes' output is exactly the op types (checked both ways at compile time).
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const _sameOps: Same<z.output<typeof diagramOpSchema>, DiagramOp> = true;
void _sameOps;
