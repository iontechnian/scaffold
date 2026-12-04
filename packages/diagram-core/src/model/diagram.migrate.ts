import { invalid } from "@scaffold/platform-core/errors";
import { DIAGRAM_FORMAT, DIAGRAM_VERSION } from "./diagram.types.js";

/**
 * Upgrades one stored version to the next: `STEPS[n]` turns a version-n document into version n+1.
 * Empty while version 1 is the only one; a version 2 adds `1: (doc) => ...` here and bumps
 * `DIAGRAM_VERSION`, and every stored diagram is upgraded when it is read or written.
 */
const STEPS: Record<number, (doc: Record<string, unknown>) => Record<string, unknown>> = {};

/**
 * Brings a parsed JSON document to the current version (`DIAGRAM_VERSION`), before the schema
 * checks it. Refuses anything that isn't a diagram document, and versions this code doesn't know
 * (newer than it writes, or not a whole number), with a hint saying what's accepted.
 */
export function migrateDiagram(raw: unknown): unknown {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw invalid("A diagram's content must be a JSON object.", `Send a diagram document: {"format": "${DIAGRAM_FORMAT}", "version": ${DIAGRAM_VERSION}, "nodes": [...], "edges": [...]}.`);
  }
  let doc = raw as Record<string, unknown>;
  if (doc.format !== DIAGRAM_FORMAT) {
    throw invalid(`A diagram document has "format": "${DIAGRAM_FORMAT}"; got ${JSON.stringify(doc.format) ?? "none"}.`, `Add "format": "${DIAGRAM_FORMAT}" and "version": ${DIAGRAM_VERSION}.`);
  }
  const version = doc.version;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
    throw invalid(`A diagram document's "version" must be a whole number from 1; got ${JSON.stringify(version) ?? "none"}.`, `Add "version": ${DIAGRAM_VERSION}.`);
  }
  if (version > DIAGRAM_VERSION) {
    throw invalid(`This diagram is version ${version}; this server reads up to version ${DIAGRAM_VERSION}.`, `Update the server, or write the diagram as version ${DIAGRAM_VERSION}.`);
  }
  for (let v = version; v < DIAGRAM_VERSION; v++) {
    const step = STEPS[v];
    if (!step) throw invalid(`No upgrade from diagram version ${v}.`, `Write the diagram as version ${DIAGRAM_VERSION}.`);
    doc = { ...step(doc), version: v + 1 };
  }
  return doc;
}
