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

export type SaveStatus = "saved" | "saving" | "conflict";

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
  if (!step.ops.length) return state;
  return { ...step.state, undo: [...state.undo, { ops: step.ops, inverse: step.inverse }], redo: [] };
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
  return { ...step.state, [from]: rest, [to]: [...state[to], { ops: last.inverse, inverse: step.inverse }] };
}

function apply(state: EditorState, ops: readonly DiagramOp[]): { state: EditorState; ops: DiagramOp[]; inverse: DiagramOp[] } | { problem: string } {
  if (!ops.length) return { state, ops: [], inverse: [] };
  const r = applyOps(state.local, ops);
  if (!r.ok) return { problem: message(r.error) };
  const inverse = diffOps(r.document, state.local);
  if (!inverse.length) return { state, ops: [], inverse: [] };
  return { state: { ...state, local: r.document, pending: [...state.pending, ...r.ops], problem: null }, ops: r.ops, inverse };
}

/** A save starts: the pending ops are sent. */
export function startSave(state: EditorState): EditorState {
  return { ...state, inflight: state.pending, pending: [], status: "saving" };
}

/** The server took the ops: its document (with links stored its way and new things placed) is the new base. */
export function saved(state: EditorState, server: Stored): EditorState {
  return rebase({ ...state, inflight: [] }, server, state.pending);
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
  if (latest.version <= state.server.version || state.inflight.length || state.status === "conflict") return state;
  return rebase(state, latest, state.pending);
}

/** Drops the local changes that no longer apply and starts again from the latest diagram. */
export function discard(state: EditorState, latest: Stored): EditorState {
  return { ...initialState(latest), problem: null };
}

/** A save that failed for another reason (offline, signed out): its ops wait for the next try. */
export function saveFailed(state: EditorState, problem: string): EditorState {
  return { ...state, pending: [...state.inflight, ...state.pending], inflight: [], status: "saved", problem };
}

function rebase(state: EditorState, server: Stored, pending: DiagramOp[]): EditorState {
  if (!pending.length) return { ...state, server, local: server.document, pending: [], status: "saved" };
  const r = applyOps(server.document, pending);
  if (!r.ok) return { ...state, server, pending, status: "conflict", problem: `Your unsaved changes no longer fit the diagram: ${message(r.error)}` };
  return { ...state, server, local: r.document, pending: r.ops, status: "saved", problem: null };
}

/** Whether something is waiting to be saved. */
export const dirty = (state: EditorState) => state.pending.length > 0 && state.status !== "conflict";
