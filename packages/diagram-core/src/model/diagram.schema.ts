import { splitLink } from "@scaffold/platform-core";
import { z } from "zod";
import { DIAGRAM_ID, DIAGRAM_ID_RULE } from "./diagram-id.js";
import { DIAGRAM_FORMAT, DIAGRAM_VERSION, type DiagramDocument } from "./diagram.types.js";

/**
 * The zod schema of a version-1 diagram document (docs/suite/diagram.md §2). Objects are strict, so
 * a misspelt field ("lable") is refused rather than dropped. `edges`, `groups` and `layout` (and
 * layout's maps) may be left out and default to empty, so an agent can write a diagram with nodes
 * alone. It checks shapes; the rules across the document (unique ids, edges to existing nodes,
 * acyclic groups) are `validateDiagram`'s.
 */
const id = z.string().regex(DIAGRAM_ID, DIAGRAM_ID_RULE);
const text = (max: number) => z.string().max(max);
const label = z.string().trim().min(1, "Give it a label.").max(200);
const link = z.string().refine((uri) => {
  try {
    splitLink(uri);
    return true;
  } catch {
    return false;
  }
}, 'Links look like scheme://target, e.g. "task://TASKER-12", "doc://arch/overview" or "file://packages/scaffold-server".');
const links = z.array(link).max(50);
const tags = z.array(text(50)).max(20);
const coord = z.number().finite();
const size = z.number().finite().positive();

const node = z.strictObject({
  id,
  label,
  kind: text(50).optional(),
  description: text(20_000).optional(),
  links: links.optional(),
  group: id.optional(),
  tags: tags.optional(),
});

const edge = z.strictObject({
  id,
  from: id,
  to: id,
  label: text(200).optional(),
  kind: text(50).optional(),
  description: text(20_000).optional(),
  links: links.optional(),
  bidirectional: z.boolean().optional(),
});

const group = z.strictObject({
  id,
  label,
  description: text(20_000).optional(),
  parent: id.optional(),
});

const point = z.strictObject({ x: coord, y: coord });

const layout = z.strictObject({
  nodes: z.record(id, z.strictObject({ x: coord, y: coord, w: size.optional(), h: size.optional(), color: text(50).optional() })).default({}),
  groups: z.record(id, z.strictObject({ x: coord, y: coord, w: size, h: size })).default({}),
  edges: z.record(id, z.strictObject({ points: z.array(point).max(200).optional(), label_at: z.number().min(0).max(1).optional() })).default({}),
  viewport: z.strictObject({ x: coord, y: coord, zoom: z.number().finite().positive() }).optional(),
});

export const diagramSchema = z.strictObject({
  format: z.literal(DIAGRAM_FORMAT),
  version: z.literal(DIAGRAM_VERSION),
  nodes: z.array(node).default([]),
  edges: z.array(edge).default([]),
  groups: z.array(group).default([]),
  layout: layout.default({ nodes: {}, groups: {}, edges: {} }),
});

// The schema's output is exactly the document type (checked both ways at compile time).
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const _sameShape: Same<z.output<typeof diagramSchema>, DiagramDocument> = true;
void _sameShape;
