// DIAG-7: the ops the canvas makes for adding, connecting, dragging, grouping, duplicating and deleting.
import { applyOps, type DiagramDocument, type DiagramOp } from "@scaffold/diagram-core";
import { describe, expect, it } from "vitest";
import { insertWaypoint, waypointPath } from "../src/edges/waypoint-path";
import { addNodeOps, connectOps, deleteOps, duplicateOps, groupOps } from "../src/editor/edit-ops";
import { growFrames } from "../src/editor/frame-fit";
import { dropOps, nudgeOps } from "../src/editor/move-ops";
import { newId } from "../src/editor/new-id";
import { systemDiagram } from "./fixtures";

const apply = (doc: DiagramDocument, ops: DiagramOp[]) => {
  const r = applyOps(doc, ops);
  if (!r.ok) throw r.error;
  return r.document;
};

describe("newId", () => {
  it("makes a readable id from the label, unique across nodes, edges and groups", () => {
    const doc = systemDiagram();
    expect(newId(doc, "Auth service")).toBe("auth-service");
    expect(newId(doc, "HTTP API!")).toBe("http-api");
    expect(newId(doc, "Server")).toBe("server-2");
    expect(newId(doc, "web-api")).toBe("web-api-2");
    expect(newId(doc, "  --  ")).toBe("node");
    expect(newId(doc, "x".repeat(100))).toHaveLength(40);
  });
});

describe("canvas ops", () => {
  it("adds a node centred where the person double-clicked, inside the frame there", () => {
    const doc = systemDiagram();
    const { id, ops } = addNodeOps(doc, { x: 220, y: 240 }, "Auth service");
    const after = apply(doc, ops);
    expect(id).toBe("auth-service");
    expect(after.nodes.find((n) => n.id === id)).toEqual({ id, label: "Auth service", group: "routes" });
    expect(after.layout.nodes[id]).toEqual({ x: 150, y: 210 }); // 136 wide, snapped to 10
    // The frame grew to hold it, and the frame around that one too.
    expect(after.layout.groups.routes).toEqual({ x: 120, y: 160, w: 200, h: 126 });
    expect(after.layout.groups.server).toEqual({ x: 100, y: 120, w: 420, h: 200 });
    expect(addNodeOps(doc, { x: 220, y: 300 }, "Queue").ops[0]).toMatchObject({ group: "server" });
  });

  it("connects two nodes, never a node to itself", () => {
    const doc = systemDiagram();
    expect(connectOps(doc, "web", "db")).toEqual({ id: "web-db", ops: [{ op: "add_edge", id: "web-db", from: "web", to: "db" }] });
    expect(connectOps(doc, "web", "web")).toBeNull();
    expect(connectOps(doc, "web", "server")).toBeNull();
  });

  it("moves a dropped node, and puts it in the frame it lands in or takes it out", () => {
    const doc = systemDiagram();
    const into = apply(doc, dropOps(doc, [{ id: "db", x: 380, y: 230 }]));
    expect(into.nodes.find((n) => n.id === "db")?.group).toBe("server");
    expect(into.layout.nodes.db).toEqual({ x: 380, y: 230 });
    const out = apply(doc, dropOps(doc, [{ id: "api", x: 700, y: 600 }]));
    expect(out.nodes.find((n) => n.id === "api")?.group).toBeUndefined();
    expect(dropOps(doc, [{ id: "db", x: 100, y: 400 }])).toEqual([]);
  });

  it("drags a frame with everything inside it", () => {
    const doc = systemDiagram();
    const after = apply(doc, dropOps(doc, [{ id: "server", x: 150, y: 170 }]));
    expect(after.layout.groups.server).toMatchObject({ x: 150, y: 170 });
    expect(after.layout.groups.routes).toMatchObject({ x: 170, y: 210 });
    expect(after.layout.nodes.api).toMatchObject({ x: 190, y: 250 });
    expect(after.layout.nodes.mcp).toMatchObject({ x: 410, y: 250 });
    expect(after.layout.nodes.web).toEqual(doc.layout.nodes.web);
    // Moving the group's member along with it doesn't move the member twice.
    expect(apply(doc, dropOps(doc, [{ id: "server", x: 150, y: 170 }, { id: "api", x: 999, y: 999 }])).layout.nodes.api).toMatchObject({ x: 190, y: 250 });
  });

  it("nudges the selection", () => {
    const doc = systemDiagram();
    const after = apply(doc, nudgeOps(doc, ["web", "db"], 10, 0));
    expect(after.layout.nodes.web).toEqual({ x: 110, y: 0 });
    expect(after.layout.nodes.db).toEqual({ x: 110, y: 400 });
  });

  it("groups the selection in a fitted frame inside the group they share", () => {
    const doc = systemDiagram();
    const made = groupOps(doc, ["api"], "Handlers")!;
    const after = apply(doc, made.ops);
    expect(after.groups.find((g) => g.id === "handlers")).toEqual({ id: "handlers", label: "Handlers", parent: "routes" });
    expect(after.nodes.find((n) => n.id === "api")?.group).toBe("handlers");
    expect(after.layout.groups.handlers).toEqual({ x: 120, y: 160, w: 200, h: 116 });
    const mixed = apply(doc, groupOps(doc, ["web", "db"])!.ops);
    expect(mixed.groups.find((g) => g.id === "group")?.parent).toBeUndefined();
    expect(groupOps(doc, ["web-api"])).toBeNull();
  });

  it("groups a group with a node inside it without taking the node out (review of PR #67)", () => {
    const doc = systemDiagram();
    const after = apply(doc, groupOps(doc, ["server", "mcp", "api"], "Backend")!.ops);
    expect(after.groups.find((g) => g.id === "server")?.parent).toBe("backend");
    expect(after.nodes.find((n) => n.id === "mcp")?.group).toBe("server");
    expect(after.nodes.find((n) => n.id === "api")?.group).toBe("routes");
    expect(after.groups.find((g) => g.id === "backend")?.parent).toBeUndefined();
  });

  it("duplicates nodes with the arrows between them, offset", () => {
    const doc = systemDiagram();
    const made = duplicateOps(doc, ["web", "api"]);
    const after = apply(doc, made.ops);
    expect(made.ids).toEqual(["web-app", "http-api"]);
    expect(after.nodes.find((n) => n.id === "http-api")).toMatchObject({ label: "HTTP API", kind: "service", group: "routes" });
    expect(after.layout.nodes["http-api"]).toEqual({ x: 180, y: 240, w: 160 });
    expect(after.edges.find((e) => e.from === "web-app")).toMatchObject({ to: "http-api", label: "HTTP /api" });
  });

  it("deletes arrows, nodes and groups, an arrow going with its node", () => {
    const doc = systemDiagram();
    const ops = deleteOps(doc, ["web-api", "api", "server", "api-db"]);
    expect(ops).toEqual([
      { op: "remove_node", id: "api" },
      { op: "remove_group", id: "server" },
    ]);
    const after = apply(doc, ops);
    expect(after.nodes.find((n) => n.id === "mcp")?.group).toBeUndefined();
    expect(after.groups).toEqual([{ id: "routes", label: "Routes" }]);
  });

  it("grows frames to hold their members, never shrinking them", () => {
    const doc = systemDiagram();
    doc.layout.nodes.api = { x: 140, y: 260, w: 160 };
    const grown = apply(doc, growFrames(doc, ["routes"]));
    expect(grown.layout.groups.routes).toEqual({ x: 120, y: 160, w: 200, h: 176 });
    // The frame around it grows too, to hold the grown frame.
    expect(grown.layout.groups.server).toEqual({ x: 100, y: 120, w: 420, h: 236 });
    expect(growFrames(systemDiagram(), ["routes"])).toEqual([]);
  });
});

describe("waypoints", () => {
  it("draws straight segments through the points with the label halfway", () => {
    const { path, label } = waypointPath({ x: 0, y: 0 }, [{ x: 0, y: 100 }], { x: 100, y: 100 });
    expect(path).toBe("M 0 0 L 0 100 L 100 100");
    expect(label).toEqual({ x: 0, y: 100 });
  });

  it("adds a bend in the middle of the longest segment", () => {
    expect(insertWaypoint([{ x: 0, y: 0 }, { x: 200, y: 0 }], [])).toEqual([{ x: 100, y: 0 }]);
    expect(insertWaypoint([{ x: 0, y: 0 }, { x: 100, y: 300 }], [{ x: 0, y: 20 }])).toEqual([{ x: 0, y: 20 }, { x: 50, y: 160 }]);
  });
});
