import { describe, expect, it } from "vitest";
import { edgeSides } from "../src/flow/edge-sides";
import { needsPlacement } from "../src/flow/needs-placement";
import { toFlowPosition } from "../src/flow/positions";
import { toFlow } from "../src/flow/to-flow";
import { systemDiagram } from "./fixtures";

describe("toFlowPosition", () => {
  it("keeps a top-level position and makes a member's relative to its frame", () => {
    expect(toFlowPosition({ x: 140, y: 200 }, undefined)).toEqual({ x: 140, y: 200 });
    expect(toFlowPosition({ x: 140, y: 200 }, { x: 120, y: 160 })).toEqual({ x: 20, y: 40 });
  });
});

describe("toFlow", () => {
  const { nodes, edges } = toFlow(systemDiagram(), null);
  const byId = new Map(nodes.map((n) => [n.id, n]));

  it("puts each frame before the frames and cards inside it", () => {
    const order = nodes.map((n) => n.id);
    expect(order.indexOf("server")).toBeLessThan(order.indexOf("routes"));
    expect(order.indexOf("routes")).toBeLessThan(order.indexOf("api"));
    expect(nodes.filter((n) => n.type === "frame").map((n) => n.id)).toEqual(["server", "routes"]);
  });

  it("lets clicks through frames (only their label takes them) but not through cards", () => {
    for (const id of ["server", "routes"]) expect(byId.get(id)!.style).toEqual({ pointerEvents: "none" });
    expect(byId.get("api")!.style).toBeUndefined();
  });

  it("converts absolute layout positions to positions relative to the parent frame", () => {
    expect(byId.get("server")).toMatchObject({ position: { x: 100, y: 120 }, width: 420, height: 200 });
    expect(byId.get("server")!.parentId).toBeUndefined();
    expect(byId.get("routes")).toMatchObject({ parentId: "server", position: { x: 20, y: 40 } });
    expect(byId.get("api")).toMatchObject({ parentId: "routes", position: { x: 20, y: 40 } });
    expect(byId.get("mcp")).toMatchObject({ parentId: "server", position: { x: 260, y: 80 } });
    expect(byId.get("web")).toMatchObject({ position: { x: 100, y: 0 } });
  });

  it("sizes cards as layout does: stored size, else the label estimate", () => {
    expect(byId.get("api")).toMatchObject({ width: 160, height: 56 });
    expect(byId.get("db")).toMatchObject({ width: 120, height: 56 });
    expect(byId.get("mcp")).toMatchObject({ width: 136 });
  });

  it("carries what the card draws", () => {
    expect(byId.get("web")!.data).toEqual({ label: "Web app", kind: "ui", more: true, color: null });
    expect(byId.get("api")!.data).toMatchObject({ more: true });
    expect(byId.get("mcp")!.data).toMatchObject({ kind: null, more: false, color: "#ff0000" });
    expect(byId.get("server")!.data).toEqual({ label: "Server", more: true });
  });

  it("draws arrows between facing sides, with arrowheads at both ends when bidirectional", () => {
    const e = new Map(edges.map((x) => [x.id, x]));
    expect(e.get("web-api")).toMatchObject({ source: "web", target: "api", sourceHandle: "bottom", targetHandle: "top", data: { label: "HTTP /api", kind: "calls" } });
    expect(e.get("web-api")!.markerStart).toBeUndefined();
    expect(e.get("api-db")!.markerStart).toBeDefined();
    expect(e.get("mcp-api")).toMatchObject({ sourceHandle: "left", targetHandle: "right", data: { label: null, kind: null } });
  });

  it("marks the selection", () => {
    const sel = toFlow(systemDiagram(), { kind: "node", id: "db" });
    expect(sel.nodes.filter((n) => n.selected).map((n) => n.id)).toEqual(["db"]);
    const edge = toFlow(systemDiagram(), { kind: "edge", id: "api-db" });
    expect(edge.edges.filter((x) => x.selected).map((x) => x.id)).toEqual(["api-db"]);
    expect(edge.nodes.some((n) => n.selected)).toBe(false);
  });

  it("leaves out what has no position yet, and the arrows to it", () => {
    const doc = systemDiagram();
    delete doc.layout.nodes.db;
    delete doc.layout.groups.routes;
    const flow = toFlow(doc, null);
    expect(flow.nodes.map((n) => n.id)).not.toContain("db");
    expect(flow.nodes.map((n) => n.id)).not.toContain("routes");
    expect(flow.edges.map((e) => e.id)).not.toContain("api-db");
    // A member of an unplaced group is drawn at its own position, outside any frame.
    expect(flow.nodes.find((n) => n.id === "api")).toMatchObject({ position: { x: 140, y: 200 } });
    expect(flow.nodes.find((n) => n.id === "api")!.parentId).toBeUndefined();
    expect(needsPlacement(doc)).toBe(true);
    expect(needsPlacement(systemDiagram())).toBe(false);
  });
});

describe("edgeSides", () => {
  const box = (x: number, y: number) => ({ x, y, w: 100, h: 50 });
  it("picks the facing sides along the longer axis", () => {
    expect(edgeSides(box(0, 0), box(0, 200))).toEqual({ source: "bottom", target: "top" });
    expect(edgeSides(box(0, 200), box(0, 0))).toEqual({ source: "top", target: "bottom" });
    expect(edgeSides(box(0, 0), box(300, 20))).toEqual({ source: "right", target: "left" });
    expect(edgeSides(box(300, 20), box(0, 0))).toEqual({ source: "left", target: "right" });
  });
});

describe("deep-link fragments", () => {
  it("reads #node= and #edge= with valid ids, and nothing else", async () => {
    const { selectionOfFragment, fragmentOfSelection } = await import("../src/fragment");
    expect(selectionOfFragment("node=api")).toEqual({ kind: "node", id: "api" });
    expect(selectionOfFragment("edge=web-api")).toEqual({ kind: "edge", id: "web-api" });
    for (const f of ["intro", "node=", "node=a b", "group=server", "node=-x", null, undefined]) expect(selectionOfFragment(f)).toBeNull();
    expect(fragmentOfSelection({ kind: "node", id: "Api.v2" })).toBe("node=Api.v2");
    expect(fragmentOfSelection({ kind: "group", id: "server" })).toBeNull();
    expect(fragmentOfSelection(null)).toBeNull();
  });
});
