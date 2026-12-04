import { invalid } from "@scaffold/platform-core/errors";
import type { z } from "zod";
import { migrateDiagram } from "./diagram.migrate.js";
import { diagramSchema } from "./diagram.schema.js";
import { DIAGRAM_FORMAT, DIAGRAM_VERSION, type DiagramDocument } from "./diagram.types.js";
import { validateDiagram } from "./diagram.validate.js";

/** The largest diagram stored, in characters of JSON. */
export const MAX_DIAGRAM = 1_000_000;

/** A new diagram with nothing in it: what `create_doc` stores for a diagram without content. */
export function emptyDiagram(): DiagramDocument {
  return { format: DIAGRAM_FORMAT, version: DIAGRAM_VERSION, nodes: [], edges: [], groups: [], layout: { nodes: {}, groups: {}, edges: {} } };
}

/**
 * Reads a diagram from its JSON text (a doc's content, or what a caller sends): parses it, brings
 * it to the current version, checks it against the schema and the document's rules, and returns it
 * with defaults filled in. Throws VALIDATION with a hint that names the field or id at fault.
 */
export function parseDiagram(json: string): DiagramDocument {
  if (json.length > MAX_DIAGRAM) {
    throw invalid(`The diagram is ${json.length} characters of JSON; the most a diagram holds is ${MAX_DIAGRAM}.`, "Split it into several diagrams, linked from each other's nodes.");
  }
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch (e) {
    throw invalid(`A diagram's content isn't valid JSON: ${(e as Error).message}`, `Send the diagram document as JSON text: {"format": "${DIAGRAM_FORMAT}", "version": ${DIAGRAM_VERSION}, "nodes": [...], "edges": [...]}.`);
  }
  const result = diagramSchema.safeParse(migrateDiagram(raw));
  if (!result.success) throw schemaError(raw, result.error);
  validateDiagram(result.data);
  return result.data;
}

/** Up to three schema problems, each with where it is: the path, and the id of the node, edge or group it's in. */
function schemaError(raw: unknown, error: z.ZodError): Error {
  const problems = error.issues.slice(0, 3).map((issue) => {
    const where = whereOf(raw, issue.path);
    return { where, text: `${where}: ${issue.message}` };
  });
  const more = error.issues.length > 3 ? `; and ${error.issues.length - 3} more` : "";
  return invalid(
    `Invalid diagram at ${problems.map((p) => p.text).join("; ")}${more}.`,
    `Fix ${problems.map((p) => p.where).join(", ")}. Nodes have id, label and optional kind, description, links, group, tags; edges id, from, to and optional label, kind, description, links, bidirectional; groups id, label and optional description, parent.`,
  );
}

/** "nodes[2].label (id \"api\")": the path, plus the id of the node, edge or group it is in when it has one. */
function whereOf(raw: unknown, path: readonly PropertyKey[]): string {
  const at = path.map((p) => (typeof p === "number" ? `[${p}]` : `.${String(p)}`)).join("").replace(/^\./, "");
  const [part, index] = path;
  const item = typeof part === "string" && typeof index === "number" ? (raw as Record<string, unknown>)[part] : undefined;
  const entry = Array.isArray(item) ? item[index as number] : undefined;
  const id = entry && typeof entry === "object" && typeof (entry as { id?: unknown }).id === "string" ? (entry as { id: string }).id : undefined;
  if (id !== undefined) return `${at} (id "${id}")`;
  return at || "the document";
}
