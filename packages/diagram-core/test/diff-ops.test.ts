// DIAG-7: diffOps, the ops from one document to another (the canvas's undo and Auto-arrange).
import { describe, expect, it } from "vitest";
import { applyOps, type DiagramDocument, diffOps, parseDiagram } from "../src/index.js";

function base(): DiagramDocument {
  return parseDiagram(
    JSON.stringify({
      format: "scaffold-diagram",
      version: 1,
      nodes: [
        { id: "api", label: "API", kind: "service", links: ["task://TASKER-1"] },
        { id: "auth", label: "Auth service", group: "backend", description: "Issues tokens.", tags: ["core"] },
        { id: "db", label: "Database", kind: "database", group: "backend" },
      ],
      edges: [
        { id: "api-auth", from: "api", to: "auth", label: "verifies" },
        { id: "auth-db", from: "auth", to: "db", bidirectional: true },
      ],
      groups: [
        { id: "cloud", label: "Cloud" },
        { id: "backend", label: "Backend", parent: "cloud" },
      ],
      layout: {
        nodes: { api: { x: 0, y: 0 }, auth: { x: 200, y: 0, w: 120, color: "#ffffff" }, db: { x: 400, y: 0 } },
        groups: { backend: { x: 180, y: -40, w: 400, h: 120 }, cloud: { x: 160, y: -80, w: 440, h: 180 } },
        edges: { "api-auth": { points: [{ x: 100, y: 0 }], label_at: 0.5 } },
      },
    }),
  );
}

const edit = (doc: DiagramDocument, ops: unknown[]) => {
  const r = applyOps(doc, ops);
  if (!r.ok) throw r.error;
  return r.document;
};

/** The document with its lists sorted by id: an add puts a thing back at the end of its list. */
const sorted = (d: DiagramDocument) => {
  const by = <T extends { id: string }>(xs: T[]) => [...xs].sort((x, y) => x.id.localeCompare(y.id));
  return { ...d, nodes: by(d.nodes), edges: by(d.edges), groups: by(d.groups) };
};

/** diffOps(a, b) applied to a gives b, and the way back too. */
function roundTrip(a: DiagramDocument, b: DiagramDocument) {
  expect(sorted(edit(a, diffOps(a, b)))).toEqual(sorted(b));
  expect(sorted(edit(b, diffOps(b, a)))).toEqual(sorted(a));
}

describe("diffOps", () => {
  it("is empty for the same document", () => {
    expect(diffOps(base(), base())).toEqual([]);
  });

  it("undoes adds, with their positions", () => {
    const a = base();
    const b = edit(a, [
      { op: "add_node", id: "cache", label: "Cache", kind: "database", group: "backend" },
      { op: "move", id: "cache", x: 600, y: 0 },
      { op: "add_edge", id: "auth-cache", from: "auth", to: "cache", label: "reads" },
      { op: "add_group", id: "edge", label: "Edge" },
      { op: "move", id: "edge", x: -200, y: 0, w: 200, h: 120 },
    ]);
    roundTrip(a, b);
  });

  it("undoes removals: the node's edges and the group's members come back", () => {
    const a = base();
    roundTrip(a, edit(a, [{ op: "remove_node", id: "auth" }]));
    roundTrip(a, edit(a, [{ op: "remove_group", id: "backend" }]));
    roundTrip(a, edit(a, [{ op: "remove_group", id: "cloud" }, { op: "remove_node", id: "db" }]));
  });

  it("undoes field changes, cleared fields included", () => {
    const a = base();
    roundTrip(
      a,
      edit(a, [
        { op: "update_node", id: "auth", label: "Auth", description: null, tags: null, kind: "service", group: null },
        { op: "update_edge", id: "auth-db", bidirectional: null, label: "writes", kind: "writes" },
        { op: "update_group", id: "backend", parent: null, description: "The servers." },
        { op: "update_node", id: "api", links: ["task://TASKER-1", "file://packages/api"] },
      ]),
    );
  });

  it("undoes moves and resizes, a cleared size or colour and edge routes included", () => {
    const a = base();
    roundTrip(
      a,
      edit(a, [
        { op: "move", id: "auth", x: 220, y: 40, w: null, color: null },
        { op: "move", id: "api", w: 160 },
        { op: "move", id: "backend", x: 0, y: 0, w: 10, h: 10 },
        { op: "move", id: "api-auth", points: null, label_at: null },
        { op: "move", id: "auth-db", points: [{ x: 1, y: 2 }] },
      ]),
    );
  });

  it("handles an edge whose ends change, which drops its route", () => {
    const a = base();
    roundTrip(a, edit(a, [{ op: "update_edge", id: "api-auth", to: "db" }]));
  });

  it("keeps the target's bends on an edge whose ends change (review of PR #67)", () => {
    const a = base();
    const b = structuredClone(a);
    b.edges[0] = { ...b.edges[0]!, to: "db" };
    b.layout.edges["api-auth"] = { points: [{ x: 100, y: 0 }], label_at: 0.5 }; // same bends as before
    expect(sorted(edit(a, diffOps(a, b)))).toEqual(sorted(b));
    const c = edit(a, [{ op: "update_edge", id: "api-auth", to: "db" }]); // the bends dropped, label_at kept
    expect(diffOps(a, c).filter((o) => o.op === "move")).toEqual([]);
  });

  it("moves only what an arrangement moved, and never clears a position", () => {
    const a = base();
    const b = structuredClone(a);
    b.layout.nodes.api = { x: 40, y: 40 };
    delete b.layout.nodes.db;
    expect(diffOps(a, b)).toEqual([{ op: "move", id: "api", x: 40, y: 40 }]);
  });
});
