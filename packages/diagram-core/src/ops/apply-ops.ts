import { invalid, ScaffoldError } from "@scaffold/platform-core/errors";
import type { z } from "zod";
import { diagramSchema } from "../model/diagram.schema.js";
import type { DiagramDocument, DiagramEdge, DiagramGroup, DiagramNode } from "../model/diagram.types.js";
import { MAX_DIAGRAM } from "../model/diagram.parse.js";
import { validateDiagram } from "../model/diagram.validate.js";
import { DIAGRAM_OP_NAMES, type DiagramOp, type MoveOp } from "./op.types.js";
import { diagramOpsSchema } from "./op.shapes.js";

/** What `applyOps` returns: the edited document, or why the ops can't be applied (nothing is). */
export type ApplyOpsResult = { ok: true; document: DiagramDocument; ops: DiagramOp[] } | { ok: false; error: ScaffoldError };

type Thing = "node" | "edge" | "group";

/**
 * Applies a list of ops to a diagram document (docs/suite/diagram.md §3, decisions.md D16), in
 * order and all or nothing. Pure: the input is not changed, and it uses nothing but the document
 * model, zod and platform-core's error class, so the canvas can run the same code for its optimistic
 * local apply (DIAG-7). The server's `DiagramService.applyOps` is the authoritative run.
 *
 * The ops are parsed with their shapes first (`diagramOpsSchema`; returned as `ops`), then applied
 * one by one; an op on an id that isn't there, or an add with an id already used, fails naming the
 * op. References between things (an edge's ends, a node's group, a group's parent) are checked once
 * at the end, with the rest of the document's rules (`validateDiagram`), so one call may add an
 * edge before the node it points to.
 *
 * Added nodes and groups have no layout entry: placing them is layout's job (`place-new`, DIAG-3).
 */
export function applyOps(document: DiagramDocument, input: readonly unknown[]): ApplyOpsResult {
  const parsed = diagramOpsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: opsShapeError(parsed.error) };
  const ops = parsed.data;
  const doc = structuredClone(document);
  try {
    ops.forEach((op, i) => applyOne(doc, op, i));
  } catch (e) {
    if (e instanceof ScaffoldError) return { ok: false, error: e };
    throw e;
  }
  return finish(doc, ops);
}

/** The edited document checked whole: its shape, its rules across things, its size. */
function finish(doc: DiagramDocument, ops: DiagramOp[]): ApplyOpsResult {
  const checked = diagramSchema.safeParse(doc);
  if (!checked.success) {
    const issue = checked.error.issues[0]!;
    return { ok: false, error: invalid(`These ops leave an invalid diagram at ${issue.path.join(".")}: ${issue.message}`, "Fix the op that sets it, then send the ops again.") };
  }
  try {
    validateDiagram(checked.data);
  } catch (e) {
    if (!(e instanceof ScaffoldError)) throw e;
    return { ok: false, error: new ScaffoldError(e.code, `After these ops: ${e.message}`, `${e.hint} Nothing was applied; send the ops again with that fixed.`) };
  }
  const size = JSON.stringify(checked.data).length;
  if (size > MAX_DIAGRAM) {
    return { ok: false, error: invalid(`These ops make the diagram ${size} characters of JSON; the most a diagram holds is ${MAX_DIAGRAM}.`, "Split it into several diagrams, linked from each other's nodes.") };
  }
  return { ok: true, document: checked.data, ops };
}

function applyOne(doc: DiagramDocument, op: DiagramOp, i: number): void {
  const at = `Op ${i + 1} (${op.op} "${op.id}")`;
  switch (op.op) {
    case "add_node":
      free(doc, op.id, at, "node");
      doc.nodes.push(fields<DiagramNode>({ ...op }));
      return;
    case "update_node":
      patch(find(doc, op.id, "node", at), op);
      return;
    case "remove_node": {
      find(doc, op.id, "node", at);
      doc.nodes = doc.nodes.filter((n) => n.id !== op.id);
      delete doc.layout.nodes[op.id];
      for (const e of doc.edges.filter((e) => e.from === op.id || e.to === op.id)) removeEdge(doc, e.id);
      return;
    }
    case "add_edge":
      free(doc, op.id, at, "edge");
      doc.edges.push(fields<DiagramEdge>({ ...op, label: op.label || undefined }));
      return;
    case "update_edge": {
      const edge = find(doc, op.id, "edge", at);
      const ends = (op.from !== undefined && op.from !== edge.from) || (op.to !== undefined && op.to !== edge.to);
      patch(edge, { ...op, ...(op.label === "" ? { label: null } : {}) });
      const route = doc.layout.edges[op.id];
      if (ends && route?.points) {
        // Points routed for the old ends make no sense for the new ones.
        delete route.points;
        if (!Object.keys(route).length) delete doc.layout.edges[op.id];
      }
      return;
    }
    case "remove_edge":
      find(doc, op.id, "edge", at);
      removeEdge(doc, op.id);
      return;
    case "add_group":
      free(doc, op.id, at, "group");
      doc.groups.push(fields<DiagramGroup>({ ...op }));
      return;
    case "update_group":
      patch(find(doc, op.id, "group", at), op);
      return;
    case "remove_group": {
      const group = find(doc, op.id, "group", at);
      // Its members move up one level: to its parent, or to the top level.
      for (const n of doc.nodes) if (n.group === op.id) setOrClear(n, "group", group.parent);
      for (const g of doc.groups) if (g.parent === op.id) setOrClear(g, "parent", group.parent);
      doc.groups = doc.groups.filter((g) => g.id !== op.id);
      delete doc.layout.groups[op.id];
      return;
    }
    case "move":
      move(doc, op, at);
      return;
    default: {
      const never: never = op;
      throw invalid(`Unknown op ${JSON.stringify((never as { op: unknown }).op)}.`, `Use one of: ${DIAGRAM_OP_NAMES.join(", ")}.`);
    }
  }
}

function move(doc: DiagramDocument, op: MoveOp, at: string): void {
  const what = thingOf(doc, op.id);
  if (!what) throw missing(`${at}: the diagram has no node, group or edge "${op.id}".`, `Use the id of one of the diagram's nodes, groups or edges: ${ids(doc)}.`);
  const allowed = { node: ["x", "y", "w", "h", "color"], group: ["x", "y", "w", "h"], edge: ["points", "label_at"] }[what];
  const given = Object.keys(op).filter((k) => k !== "op" && k !== "id" && op[k as keyof MoveOp] !== undefined);
  const wrong = given.filter((k) => !allowed.includes(k));
  if (wrong.length) throw invalid(`${at}: "${op.id}" is ${what === "edge" ? "an" : "a"} ${what}, which has no ${wrong.join(", ")} to move.`, `For ${what === "edge" ? "an" : "a"} ${what}, give ${allowed.join(", ")}.`);
  if (!given.length) throw invalid(`${at}: nothing to move.`, `For ${what === "edge" ? "an" : "a"} ${what}, give ${allowed.join(", ")}.`);
  const { op: _op, id: _id, ...layout } = op;
  if (what === "edge") {
    const entry = { ...doc.layout.edges[op.id] };
    patch(entry, layout);
    if (Object.keys(entry).length) doc.layout.edges[op.id] = entry;
    else delete doc.layout.edges[op.id];
    return;
  }
  const current = what === "node" ? doc.layout.nodes[op.id] : doc.layout.groups[op.id];
  if (what === "group" && (op.w === null || op.h === null)) throw invalid(`${at}: a group's size can't be cleared.`, "Give the group's w and h as numbers, or leave them out to keep its size.");
  const needed = what === "node" ? ["x", "y"] : ["x", "y", "w", "h"];
  const lacking = current ? [] : needed.filter((k) => op[k as keyof MoveOp] == null);
  if (lacking.length) throw invalid(`${at}: ${what} "${op.id}" has no position yet, so its first move needs ${needed.join(", ")}; ${lacking.join(", ")} missing.`, `Give ${needed.join(", ")} to place it.`);
  const entry = { ...current } as Record<string, unknown>;
  patch(entry, layout);
  if (what === "node") doc.layout.nodes[op.id] = entry as DiagramDocument["layout"]["nodes"][string];
  else doc.layout.groups[op.id] = entry as DiagramDocument["layout"]["groups"][string];
}

function removeEdge(doc: DiagramDocument, id: string): void {
  doc.edges = doc.edges.filter((e) => e.id !== id);
  delete doc.layout.edges[id];
}

/** The thing an id names: ids are unique across nodes, edges and groups. */
function thingOf(doc: DiagramDocument, id: string): Thing | undefined {
  if (doc.nodes.some((n) => n.id === id)) return "node";
  if (doc.edges.some((e) => e.id === id)) return "edge";
  if (doc.groups.some((g) => g.id === id)) return "group";
  return undefined;
}

/** For an add op: the id must not name anything yet. */
function free(doc: DiagramDocument, id: string, at: string, adding: Thing): void {
  const taken = thingOf(doc, id);
  if (taken) {
    throw invalid(
      `${at}: the id "${id}" is already used by ${taken === "edge" ? "an" : "a"} ${taken}.`,
      `Pick another id (ids are unique across nodes, edges and groups)${taken === adding ? `, or change the existing ${taken} with update_${taken}` : ""}.`,
    );
  }
}

function find(doc: DiagramDocument, id: string, want: "node", at: string): DiagramNode;
function find(doc: DiagramDocument, id: string, want: "edge", at: string): DiagramEdge;
function find(doc: DiagramDocument, id: string, want: "group", at: string): DiagramGroup;
function find(doc: DiagramDocument, id: string, want: Thing, at: string): DiagramNode | DiagramEdge | DiagramGroup {
  const found = want === "node" ? doc.nodes.find((n) => n.id === id) : want === "edge" ? doc.edges.find((e) => e.id === id) : doc.groups.find((g) => g.id === id);
  if (found) return found;
  const other = thingOf(doc, id);
  if (other) throw missing(`${at}: "${id}" is ${other === "edge" ? "an" : "a"} ${other}, not ${want === "edge" ? "an" : "a"} ${want}.`, `Use the ${other} ops for it (e.g. update_${other}), or one of the diagram's ${want}s: ${ids(doc, want)}.`);
  throw missing(`${at}: the diagram has no ${want} "${id}".`, `Use one of the diagram's ${want}s: ${ids(doc, want)}. Re-read the diagram if someone else may have removed it.`);
}

const missing = (message: string, hint: string) => new ScaffoldError("NOT_FOUND", message, hint);

/** Sets the op's fields on a thing: undefined leaves a field as it is, null removes it. `op` and `id` are not fields. */
function patch(target: object, op: object): void {
  const t = target as Record<string, unknown>;
  for (const [key, value] of Object.entries(op)) {
    if (key === "op" || key === "id" || value === undefined) continue;
    if (value === null) delete t[key];
    else t[key] = value;
  }
}

function setOrClear<T extends object, K extends keyof T>(target: T, key: K, value: T[K] | undefined): void {
  if (value === undefined) delete target[key];
  else target[key] = value;
}

/** An add op's fields as the thing it adds: without `op`, and without fields left out. */
function fields<T>(op: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(op)) if (key !== "op" && value !== undefined) out[key] = value;
  return out as T;
}

/** Up to 10 ids for a hint, of one kind of thing or of all. */
function ids(doc: DiagramDocument, want?: Thing): string {
  const all = [...(!want || want === "node" ? doc.nodes : []), ...(!want || want === "group" ? doc.groups : []), ...(!want || want === "edge" ? doc.edges : [])].map((t) => t.id);
  if (!all.length) return "(none yet)";
  return all.length > 10 ? `${all.slice(0, 10).join(", ")}, ...` : all.join(", ");
}

/** Up to three problems with the ops' shapes, each with the op it is in. */
function opsShapeError(error: z.ZodError): ScaffoldError {
  const problems = error.issues.slice(0, 3).map((issue) => {
    const [index, ...rest] = issue.path;
    const where = typeof index === "number" ? `op ${index + 1}${rest.length ? ` (${rest.join(".")})` : ""}` : "ops";
    return `${where}: ${issue.message}`;
  });
  const more = error.issues.length > 3 ? `; and ${error.issues.length - 3} more` : "";
  return invalid(
    `Invalid ops: ${problems.join("; ")}${more}.`,
    `Each op is an object with "op" (one of ${DIAGRAM_OP_NAMES.join(", ")}), "id" and that op's fields; update ops take null to clear a field. Nothing was applied.`,
  );
}
