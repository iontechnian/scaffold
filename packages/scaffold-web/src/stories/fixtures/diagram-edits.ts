// A story's `api.applyDiagramOps`: it applies the ops in memory, the way the server does, so a diagram
// editor in a story keeps its edits after they save (the editor rebases onto the document it gets back).
import type { DiagramDocument, DiagramOp } from "@scaffold/diagram-web";
import { applyOps } from "@scaffold/diagram-core/ops";
import type { DiagramEdit } from "../../api/diagrams";
import { ApiError } from "../api-stub";

/**
 * Starts each diagram from `start()`. Ops that don't apply are refused like the server's 400 (an
 * ApiError with a code, so the editor stops rather than retrying). Pass `reset` as the meta's
 * `beforeEach`, so each story starts from `start()` again.
 */
export function diagramEdits(start: () => DiagramDocument) {
  const stored = new Map<string, { document: DiagramDocument; version: number }>();
  return {
    applyDiagramOps(id: string, ops: readonly DiagramOp[], expectedVersion: number): DiagramEdit {
      const current = stored.get(id) ?? { document: start(), version: expectedVersion };
      const res = applyOps(current.document, ops);
      if (!res.ok) throw new ApiError(res.error.message, res.error.hint, undefined, res.error.code);
      const next = { document: res.document, version: current.version + 1 };
      stored.set(id, next);
      return { uri: `doc://${id}`, version: next.version, changed: res.ops.length > 0, summary: null, document: next.document };
    },
    reset: () => stored.clear(),
  };
}
