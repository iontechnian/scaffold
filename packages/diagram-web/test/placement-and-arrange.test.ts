// DIAG-7 (review of PR #67): the editor builds its ops from the current document, not from the last
// one placed (overlayPlacement), and Auto-arrange applies to the document as it is when it finishes.
import { applyOps } from "@scaffold/diagram-core/ops";
import type { DiagramDocument, DiagramOp } from "@scaffold/diagram-core";
import { describe, expect, it } from "vitest";
import { arrangeOps } from "../src/editor/arrange-ops";
import { addNodeOps } from "../src/editor/edit-ops";
import { overlayPlacement } from "../src/flow/overlay-placement";
import { systemDiagram } from "./fixtures";

const apply = (doc: DiagramDocument, ops: DiagramOp[]) => {
  const r = applyOps(doc, ops);
  if (!r.ok) throw r.error;
  return r.document;
};

describe("overlayPlacement", () => {
  it("is the placement itself for the document it was made for", () => {
    const from = systemDiagram();
    const placed = structuredClone(from);
    expect(overlayPlacement(from, from, placed)).toBe(placed);
  });

  it("shows a newer document with the last placement's positions for what it lacks", () => {
    const from = systemDiagram();
    delete from.layout.nodes.db; // unplaced: placeNew put it at (100, 420)
    const placed = structuredClone(from);
    placed.layout.nodes.db = { x: 100, y: 420 };
    placed.layout.groups.server = { x: 100, y: 120, w: 420, h: 220 }; // a frame placeNew grew
    // Then the person added a node and dragged mcp, before a new placement came back.
    const added = addNodeOps(from, { x: 700, y: 50 }, "api");
    const doc = apply(from, [...added.ops, { op: "move", id: "mcp", x: 380, y: 210 }]);
    const shown = overlayPlacement(doc, from, placed);
    expect(shown.nodes.map((n) => n.id)).toContain(added.id); // the edit just made is there
    expect(shown.layout.nodes[added.id]).toEqual(doc.layout.nodes[added.id]);
    expect(shown.layout.nodes.mcp).toEqual({ x: 380, y: 210, color: "#ff0000" }); // changed since: kept
    expect(shown.layout.nodes.db).toEqual({ x: 100, y: 420 }); // from the placement
    expect(shown.layout.groups.server).toEqual({ x: 100, y: 120, w: 420, h: 220 }); // unchanged since: placement's
    // A second quick add gets its own id: the ops see the first.
    expect(addNodeOps(shown, { x: 700, y: 150 }, "api").id).not.toBe(added.id);
  });
});

describe("arrangeOps", () => {
  it("moves what is there when the layout comes back, leaving out what was removed meanwhile", () => {
    const before = systemDiagram();
    const arranged = structuredClone(before);
    for (const [id, at] of Object.entries(arranged.layout.nodes)) arranged.layout.nodes[id] = { ...at, x: at.x + 1000 };
    const now = apply(before, [{ op: "remove_node", id: "db" }]); // deleted while "Arranging…"
    const ops = arrangeOps(now, arranged);
    expect(ops.some((o) => "id" in o && o.id === "db")).toBe(false);
    const after = apply(now, ops); // applies, rather than failing on db
    expect(after.layout.nodes.web?.x).toBe(1100);
  });

  it("is nothing when the arrangement changes nothing", () => {
    const doc = systemDiagram();
    expect(arrangeOps(doc, structuredClone(doc))).toEqual([]);
  });
});
