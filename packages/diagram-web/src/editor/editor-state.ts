import type { DiagramDocument, DiagramOp } from "@scaffold/diagram-core";
import { applyOps, diffOps } from "@scaffold/diagram-core/ops";

/** A diagram as the server has it: the document and its doc version. */
export interface Stored {
  document: DiagramDocument;
  version: number;
}

/** One undoable edit: its ops, and the ops back to the document before it. */
export interface Step {
  ops: DiagramOp[];
  inverse: DiagramOp[];
}

/**
 * `conflict`: the unsaved ops no longer apply to the latest diagram; `failed`: the server refused a
 * save for a reason sending it again won't fix (signed out, an op it rejects). Neither is saved
 * automatically: the person tries again or takes the latest.
 */
export type SaveStatus = "saved" | "saving" | "conflict" | "failed";

/**
 * The editor's state (diagram.md §3, §6): what the server last confirmed, the local document (the
 * server's with the unsaved ops applied, optimistically, with diagram-core's own `applyOps`), the
 * ops being sent (`inflight`) and those waiting for the next save (`pending`), and the undo and redo
 * stacks. Every function here is pure and returns a new state, so the hook only adds timers and I/O.
 */
export interface EditorState {
  server: Stored;
  local: DiagramDocument;
  inflight: DiagramOp[];
  pending: DiagramOp[];
  undo: Step[];
  redo: Step[];
  status: SaveStatus;
  /** Why the last edit, undo or save didn't go through, for the status line; null when all is well. */
  problem: string | null;
}

export function initialState(server: Stored): EditorState {
  return { server, local: server.document, inflight: [], pending: [], undo: [], redo: [], status: "saved", problem: null };
}

const message = (e: { message: string; hint?: string | undefined }) => (e.hint ? `${e.message} ${e.hint}` : e.message);

/** Applies an edit locally and queues its ops for saving; its inverse goes on the undo stack. */
export function edit(state: EditorState, ops: readonly DiagramOp[]): EditorState {
  const step = apply(state, ops);
  if ("problem" in step) return { ...state, problem: step.problem };
  if (step.state === state) return state;
  // An edit whose way back the ops can't express (placing a node that had no stored position) is
  // still saved; it just isn't an undo step.
  const undo = step.inverse.length ? [...state.undo, { ops: step.ops, inverse: step.inverse }] : state.undo;
  return { ...step.state, undo, redo: [] };
}

/** Undoes the last edit by applying its inverse (as new ops, so it is saved like any edit). */
export function undo(state: EditorState): EditorState {
  return replay(state, "undo", "redo");
}

export function redo(state: EditorState): EditorState {
  return replay(state, "redo", "undo");
}

function replay(state: EditorState, from: "undo" | "redo", to: "undo" | "redo"): EditorState {
  const last = state[from].at(-1);
  if (!last) return state;
  const rest = state[from].slice(0, -1);
  const step = apply(state, last.inverse);
  if ("problem" in step) {
    // Someone else changed what the edit touched (an agent removed the node, say): it can't be undone.
    return { ...state, [from]: rest, problem: `Can't ${from} that: ${step.problem}` };
  }
  const back = step.inverse.length ? [...state[to], { ops: last.inverse, inverse: step.inverse }] : state[to];
  return { ...step.state, [from]: rest, [to]: back };
}

function apply(state: EditorState, ops: readonly DiagramOp[]): { state: EditorState; ops: DiagramOp[]; inverse: DiagramOp[] } | { problem: string } {
  if (!ops.length) return { state, ops: [], inverse: [] };
  const r = applyOps(state.local, ops);
  if (!r.ok) return { problem: message(r.error) };
  // "No change" is decided on the documents: an inverse can be empty although something changed.
  if (sameJson(r.document, state.local)) return { state, ops: [], inverse: [] };
  const inverse = diffOps(r.document, state.local);
  // A conflict or a refused save keeps its reason on show until it is settled.
  const problem = state.status === "conflict" || state.status === "failed" ? state.problem : null;
  return { state: { ...state, local: r.document, pending: [...state.pending, ...r.ops], problem }, ops: r.ops, inverse };
}

/** A save starts: the pending ops are sent. */
export function startSave(state: EditorState): EditorState {
  return { ...state, inflight: state.pending, pending: [], status: "saving" };
}

/** The server took the ops: its document (with links stored its way and new things placed) is the new base. */
export function saved(state: EditorState, server: Stored): EditorState {
  return rebase({ ...state, inflight: [], problem: null }, server, state.pending);
}

/**
 * The save hit someone else's edit (CONFLICT): the latest diagram becomes the base and the ops sent
 * go back in front of the pending ones, to be sent again. Only if they no longer apply (the node
 * they edit was removed, say) is it a conflict the person has to settle.
 */
export function conflicted(state: EditorState, latest: Stored): EditorState {
  return rebase({ ...state, inflight: [] }, latest, [...state.inflight, ...state.pending]);
}

/** A newer version read while nothing is being sent (another person's or an agent's edit). */
export function remote(state: EditorState, latest: Stored): EditorState {
  if (latest.version <= state.server.version || state.inflight.length || state.status === "conflict" || state.status === "failed") return state;
  return rebase(state, latest, state.pending);
}

/** Drops the local changes that no longer apply and starts again from the latest diagram. */
export function discard(state: EditorState, latest: Stored): EditorState {
  return { ...initialState(latest), problem: null };
}

/**
 * A save that failed for another reason: its ops wait for the next try. `refused` (signed out, an op
 * the server rejects) stops saving until the person tries again or takes the latest; otherwise
 * (offline, a server error) the editor tries again by itself, later.
 */
export function saveFailed(state: EditorState, problem: string, refused = false): EditorState {
  return { ...state, pending: [...state.inflight, ...state.pending], inflight: [], status: refused ? "failed" : "saved", problem };
}

/** After a refused save: send the unsaved ops again (the person signed in again, say). */
export function retry(state: EditorState): EditorState {
  return state.status === "failed" ? { ...state, status: "saved", problem: null } : state;
}

function rebase(state: EditorState, server: Stored, pending: DiagramOp[]): EditorState {
  if (!pending.length) return { ...state, server, local: server.document, pending: [], status: "saved" };
  const r = applyOps(server.document, pending);
  if (!r.ok) return { ...state, server, pending, status: "conflict", problem: `Your unsaved changes no longer fit the diagram: ${message(r.error)}` };
  return { ...state, server, local: r.document, pending: r.ops, status: "saved", problem: null };
}

/** Whether something is waiting to be saved automatically. */
export const dirty = (state: EditorState) => state.pending.length > 0 && state.status !== "conflict" && state.status !== "failed";

/** Whether some edit isn't stored yet (waiting, being sent, or stuck behind a conflict or a refusal). */
export const unsaved = (state: EditorState) => state.pending.length > 0 || state.inflight.length > 0;

/** Whether two JSON values are equal, whatever the order of their objects' keys. */
function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === (b as unknown[]).length && a.every((x, i) => sameJson(x, (b as unknown[])[i]));
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  const keys = Object.keys(x).filter((k) => x[k] !== undefined);
  return keys.length === Object.keys(y).filter((k) => y[k] !== undefined).length && keys.every((k) => sameJson(x[k], y[k]));
}
