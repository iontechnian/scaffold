// DIAG-3: autoLayout, the canvas's Auto-arrange (docs/suite/diagram.md §4).
import { describe, expect, it } from "vitest";
import { autoLayout, validateDiagram } from "../src/index.js";
import { diagram, edge, expectClearOfOtherFrames, expectGroupsHoldMembers, expectNoOverlaps, groupBox, node, nodeBox, overlap } from "./layout-helpers.js";

describe("autoLayout", () => {
  const doc = diagram({
    nodes: [node("web", "client"), node("api", "server"), node("auth", "server"), node("db"), node("cache"), node("orphan")],
    groups: [{ id: "client", label: "Clients" }, { id: "server", label: "Server", parent: "deploy" }, { id: "deploy", label: "Deployment" }],
    edges: [edge("web", "api"), edge("api", "auth"), edge("api", "db"), edge("api", "cache"), { id: "loop", from: "db", to: "db" }],
    layout: {
      nodes: { web: { x: 0, y: 0, color: "#123" }, api: { x: 0, y: 0, w: 240, h: 80 }, db: { x: 0, y: 0 } },
      groups: { client: { x: 0, y: 0, w: 10, h: 10 } },
      edges: { "web-api": { points: [{ x: 1, y: 2 }], label_at: 0.3 }, "api-db": { points: [{ x: 5, y: 5 }] } },
      viewport: { x: 1, y: 2, zoom: 0.5 },
    },
  });

  it("positions every node and group, without overlaps, groups around their members", async () => {
    const out = await autoLayout(doc);
    expectNoOverlaps(out, 10);
    expectGroupsHoldMembers(out);
    expectClearOfOtherFrames(out);
    expect(overlap(groupBox(out, "client"), groupBox(out, "deploy"))).toBe(false);
    expect(nodeBox(out, "web").y).toBeLessThan(nodeBox(out, "api").y);
    expect(nodeBox(out, "api").y).toBeLessThan(nodeBox(out, "db").y);
  });

  it("keeps node sizes, colours, label positions and the viewport, and drops stale waypoints", async () => {
    const out = await autoLayout(doc);
    expect(out.layout.nodes.web?.color).toBe("#123");
    expect(out.layout.nodes.api).toMatchObject({ w: 240, h: 80 });
    expect(out.layout.edges).toEqual({ "web-api": { label_at: 0.3 } });
    expect(out.layout.viewport).toEqual(doc.layout.viewport);
    expect(out.nodes).toBe(doc.nodes);
    expect(() => validateDiagram(out)).not.toThrow();
  });

  it("handles an empty diagram", async () => {
    const out = await autoLayout(diagram({ nodes: [] }));
    expect(out.layout).toEqual({ nodes: {}, groups: {}, edges: {} });
  });
});
