// DIAG-2: the diagram operations, applied purely (applyOps) and described by label (describeOps).
import { ScaffoldError } from "@scaffold/platform-core";
import { describe, expect, it } from "vitest";
import { applyOps, type DiagramDocument, describeOps, parseDiagram } from "../src/index.js";

/** API -> Auth -> DB, with Auth and DB in group "backend" inside "cloud", and some layout. */
function base(): DiagramDocument {
  return parseDiagram(
    JSON.stringify({
      format: "scaffold-diagram",
      version: 1,
      nodes: [
        { id: "api", label: "API", kind: "service" },
        { id: "auth", label: "Auth service", group: "backend", description: "Issues tokens.", tags: ["core"] },
        { id: "db", label: "Database", kind: "database", group: "backend" },
      ],
      edges: [
        { id: "api-auth", from: "api", to: "auth", label: "verifies" },
        { id: "auth-db", from: "auth", to: "db" },
      ],
      groups: [
        { id: "cloud", label: "Cloud" },
        { id: "backend", label: "Backend", parent: "cloud" },
      ],
      layout: {
        nodes: { api: { x: 0, y: 0 }, auth: { x: 200, y: 0, w: 120, color: "#fff" }, db: { x: 400, y: 0 } },
        groups: { backend: { x: 180, y: -20, w: 400, h: 100 } },
        edges: { "api-auth": { points: [{ x: 100, y: 0 }], label_at: 0.5 }, "auth-db": { points: [{ x: 300, y: 0 }] } },
      },
    }),
  );
}

function ok(doc: DiagramDocument, ops: unknown[]) {
  const result = applyOps(doc, ops);
  if (!result.ok) throw result.error;
  return result;
}

function fails(doc: DiagramDocument, ops: unknown[], code = "VALIDATION") {
  const result = applyOps(doc, ops);
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error("expected a failure");
  expect(result.error).toBeInstanceOf(ScaffoldError);
  expect(result.error.code).toBe(code);
  expect(result.error.hint).toBeTruthy();
  return result.error;
}

describe("applyOps", () => {
  it("adds nodes, edges and groups, without layout, and leaves the input unchanged", () => {
    const doc = base();
    const copy = structuredClone(doc);
    const { document } = ok(doc, [
      { op: "add_edge", id: "api-cache", from: "api", to: "cache", label: "  ", kind: "reads" }, // before its node: references are checked at the end
      { op: "add_group", id: "edge-tier", label: "Edge", parent: "cloud" },
      { op: "add_node", id: "cache", label: " Cache ", kind: "database", group: "edge-tier", links: ["file://packages/cache"] },
    ]);
    expect(doc).toEqual(copy);
    expect(document.nodes.at(-1)).toEqual({ id: "cache", label: "Cache", kind: "database", group: "edge-tier", links: ["file://packages/cache"] });
    expect(document.edges.at(-1)).toEqual({ id: "api-cache", from: "api", to: "cache", kind: "reads" }); // a blank label is none
    expect(document.groups.at(-1)).toEqual({ id: "edge-tier", label: "Edge", parent: "cloud" });
    expect(document.layout.nodes.cache).toBeUndefined();
    expect(document.layout.groups["edge-tier"]).toBeUndefined();
  });

  it("updates nodes: fields left out stay, null clears", () => {
    const { document } = ok(base(), [{ op: "update_node", id: "auth", label: "Auth", description: null, group: null, kind: "service", tags: null }]);
    expect(document.nodes[1]).toEqual({ id: "auth", label: "Auth", kind: "service" });
    expect(document.layout.nodes.auth).toEqual({ x: 200, y: 0, w: 120, color: "#fff" });
  });

  it("updates edges, dropping routed points when an end changes", () => {
    const doc = base();
    const relabelled = ok(doc, [{ op: "update_edge", id: "api-auth", label: null, bidirectional: true, links: ["task://TASKER-1"] }]).document;
    expect(relabelled.edges[0]).toEqual({ id: "api-auth", from: "api", to: "auth", bidirectional: true, links: ["task://TASKER-1"] });
    expect(relabelled.layout.edges["api-auth"]).toEqual({ points: [{ x: 100, y: 0 }], label_at: 0.5 });

    const blank = ok(doc, [{ op: "update_edge", id: "api-auth", label: " " }]).document;
    expect(blank.edges[0]!.label).toBeUndefined();

    const rewired = ok(doc, [
      { op: "update_edge", id: "api-auth", to: "db" },
      { op: "update_edge", id: "auth-db", from: "api" },
    ]).document;
    expect(rewired.edges.map((e) => [e.from, e.to])).toEqual([
      ["api", "db"],
      ["api", "db"],
    ]);
    expect(rewired.layout.edges["api-auth"]).toEqual({ label_at: 0.5 });
    expect(rewired.layout.edges["auth-db"]).toBeUndefined();
  });

  it("updates groups", () => {
    const { document } = ok(base(), [{ op: "update_group", id: "backend", label: "Services", parent: null, description: "Server side." }]);
    expect(document.groups[1]).toEqual({ id: "backend", label: "Services", description: "Server side." });
  });

  it("remove_node removes its edges and their layout", () => {
    const { document } = ok(base(), [{ op: "remove_node", id: "auth" }]);
    expect(document.nodes.map((n) => n.id)).toEqual(["api", "db"]);
    expect(document.edges).toEqual([]);
    expect(document.layout.nodes.auth).toBeUndefined();
    expect(document.layout.edges).toEqual({});
  });

  it("remove_edge removes the edge and its layout", () => {
    const { document } = ok(base(), [{ op: "remove_edge", id: "api-auth" }]);
    expect(document.edges.map((e) => e.id)).toEqual(["auth-db"]);
    expect(document.layout.edges["api-auth"]).toBeUndefined();
  });

  it("remove_group moves its nodes and groups to its parent, or to the top level", () => {
    const doc = ok(base(), [{ op: "add_group", id: "inner", label: "Inner", parent: "backend" }]).document;
    const once = ok(doc, [{ op: "remove_group", id: "backend" }]).document;
    expect(once.nodes.map((n) => n.group)).toEqual([undefined, "cloud", "cloud"]);
    expect(once.groups).toEqual([
      { id: "cloud", label: "Cloud" },
      { id: "inner", label: "Inner", parent: "cloud" },
    ]);
    expect(once.layout.groups).toEqual({});
    const twice = ok(once, [{ op: "remove_group", id: "cloud" }]).document;
    expect(twice.nodes.every((n) => !("group" in n))).toBe(true);
    expect(twice.groups).toEqual([{ id: "inner", label: "Inner" }]);
  });

  it("move places, resizes and colours nodes, sizes groups and routes edges", () => {
    const doc = ok(base(), [
      { op: "add_node", id: "cache", label: "Cache" },
      { op: "add_group", id: "edge-tier", label: "Edge" },
    ]).document;
    const { document } = ok(doc, [
      { op: "move", id: "cache", x: 10, y: 20 },
      { op: "move", id: "auth", x: 210, w: null, color: null, h: 80 },
      { op: "move", id: "edge-tier", x: 0, y: 0, w: 300, h: 200 },
      { op: "move", id: "backend", w: 500 },
      { op: "move", id: "api-auth", points: null },
      { op: "move", id: "auth-db", points: null },
      { op: "move", id: "api-auth", label_at: 0.25 },
    ]);
    expect(document.layout.nodes.cache).toEqual({ x: 10, y: 20 });
    expect(document.layout.nodes.auth).toEqual({ x: 210, y: 0, h: 80 });
    expect(document.layout.groups["edge-tier"]).toEqual({ x: 0, y: 0, w: 300, h: 200 });
    expect(document.layout.groups.backend).toEqual({ x: 180, y: -20, w: 500, h: 100 });
    expect(document.layout.edges).toEqual({ "api-auth": { label_at: 0.25 } });
    // Only the layout moved.
    expect({ ...document, layout: undefined }).toEqual({ ...doc, layout: undefined });
  });

  it("refuses a move with fields that don't fit, or a first placement without a position", () => {
    const doc = ok(base(), [
      { op: "add_node", id: "cache", label: "Cache" },
      { op: "add_group", id: "edge-tier", label: "Edge" },
    ]).document;
    expect(fails(doc, [{ op: "move", id: "api-auth", x: 1 }]).message).toMatch(/is an edge, which has no x to move/);
    expect(fails(doc, [{ op: "move", id: "backend", color: "#000" }]).message).toMatch(/is a group, which has no color/);
    expect(fails(doc, [{ op: "move", id: "api", points: [] }]).message).toMatch(/is a node, which has no points/);
    expect(fails(doc, [{ op: "move", id: "cache", x: 1 }]).message).toMatch(/has no position yet.*y missing/);
    expect(fails(doc, [{ op: "move", id: "edge-tier", x: 1, y: 1, w: 10 }]).message).toMatch(/h missing/);
    expect(fails(doc, [{ op: "move", id: "backend", w: null }]).message).toMatch(/group's size can't be cleared/);
    expect(fails(doc, [{ op: "move", id: "api" }]).message).toMatch(/nothing to move/);
    expect(fails(doc, [{ op: "move", id: "nope", x: 1, y: 1 }], "NOT_FOUND").message).toMatch(/no node, group or edge "nope"/);
  });

  it("refuses ops on missing ids, naming the op", () => {
    const doc = base();
    const err = fails(doc, [{ op: "add_node", id: "x", label: "X" }, { op: "update_node", id: "ghost", label: "Boo" }], "NOT_FOUND");
    expect(err.message).toBe('Op 2 (update_node "ghost"): the diagram has no node "ghost".');
    expect(err.hint).toMatch(/api, auth, db, x/);
    fails(doc, [{ op: "remove_node", id: "ghost" }], "NOT_FOUND");
    fails(doc, [{ op: "update_edge", id: "ghost" }], "NOT_FOUND");
    fails(doc, [{ op: "remove_edge", id: "ghost" }], "NOT_FOUND");
    fails(doc, [{ op: "update_group", id: "ghost" }], "NOT_FOUND");
    fails(doc, [{ op: "remove_group", id: "ghost" }], "NOT_FOUND");
    // An id of another kind of thing says so.
    const wrong = fails(doc, [{ op: "update_node", id: "api-auth", label: "X" }], "NOT_FOUND");
    expect(wrong.message).toMatch(/"api-auth" is an edge, not a node/);
    expect(wrong.hint).toMatch(/update_edge/);
    // Removed earlier in the same ops.
    fails(doc, [{ op: "remove_node", id: "auth" }, { op: "update_edge", id: "api-auth", label: "x" }], "NOT_FOUND");
  });

  it("refuses duplicate ids, across nodes, edges and groups", () => {
    const doc = base();
    const err = fails(doc, [{ op: "add_node", id: "api", label: "Another API" }]);
    expect(err.message).toBe('Op 1 (add_node "api"): the id "api" is already used by a node.');
    expect(err.hint).toMatch(/update_node/);
    expect(fails(doc, [{ op: "add_edge", id: "backend", from: "api", to: "db" }]).message).toMatch(/already used by a group/);
    expect(fails(doc, [{ op: "add_group", id: "x", label: "X" }, { op: "add_node", id: "x", label: "X" }]).message).toMatch(/Op 2/);
  });

  it("checks references once all ops are applied, and applies nothing on failure", () => {
    const doc = base();
    const dangling = fails(doc, [{ op: "add_edge", id: "e", from: "api", to: "nowhere" }]);
    expect(dangling.message).toMatch(/^After these ops: Edge "e" goes to "nowhere"/);
    expect(dangling.hint).toMatch(/Nothing was applied/);
    expect(fails(doc, [{ op: "update_node", id: "api", group: "nope" }]).message).toMatch(/Node "api" is in group "nope"/);
    expect(fails(doc, [{ op: "update_group", id: "cloud", parent: "backend" }]).message).toMatch(/cycle/);
    expect(doc).toEqual(base());
  });

  it("refuses malformed ops, naming the op and field", () => {
    const doc = base();
    expect(fails(doc, [{ op: "add_node", id: "x", label: "X" }, { op: "add_node", id: "has space", label: "Y" }]).message).toMatch(/op 2 \(id\)/);
    expect(fails(doc, [{ op: "update_node", id: "api", lable: "X" }]).message).toMatch(/op 1/);
    expect(fails(doc, [{ op: "update_node", id: "api", label: null }]).message).toMatch(/op 1 \(label\)/);
    expect(fails(doc, [{ op: "add_node", id: "x", label: "   " }]).message).toMatch(/op 1 \(label\)/);
    expect(fails(doc, [{ op: "rename_node", id: "api" }]).hint).toMatch(/add_node, update_node/);
    expect(fails(doc, [{ op: "add_node", id: "x", label: "X", links: ["javascript:alert(1)"] }]).message).toMatch(/op 1 \(links/);
    fails(doc, []);
  });
});

describe("describeOps", () => {
  const say = (ops: unknown[], doc = base()) => {
    const { document, ops: parsed } = ok(doc, ops);
    return describeOps(doc, document, parsed);
  };

  it("reads as diagram.md's example", () => {
    expect(
      say([
        { op: "add_node", id: "auth2", label: "Auth service 2" },
        { op: "add_node", id: "store", label: "Token store" },
        { op: "add_edge", id: "api-auth2", from: "api", to: "auth2" },
      ]),
    ).toBe("added nodes Auth service 2, Token store; connected API to Auth service 2");
  });

  it("names renames, regrouping, field updates, removals and layout", () => {
    expect(
      say([
        { op: "update_node", id: "api", label: "Gateway", description: "Front door.", kind: "service" }, // kind unchanged: not mentioned
        { op: "update_node", id: "db", group: null },
        { op: "update_node", id: "api", group: "cloud" },
        { op: "remove_edge", id: "api-auth" },
        { op: "remove_node", id: "auth" },
        { op: "update_group", id: "backend", label: "Services" },
        { op: "move", id: "api", x: 5 },
        { op: "move", id: "backend", x: 5 },
      ]),
    ).toBe(
      "renamed API to Gateway, Backend to Services; updated node Gateway (description); moved Database out of Services, Gateway into Cloud; disconnected API from Auth service; removed node Auth service (and 1 edge); rearranged the layout (1 node, 1 group)",
    );
  });

  it("names an edge by its nodes' labels", () => {
    expect(say([{ op: "update_edge", id: "auth-db", label: "reads", kind: "reads" }])).toBe("updated edge Auth service -> Database (label, kind)");
  });

  it("counts a removed node's edges, removed groups, and caps long lists", () => {
    expect(say([{ op: "remove_node", id: "auth" }, { op: "remove_group", id: "backend" }])).toBe("removed node Auth service (and 2 edges); removed group Backend");
    const many = Array.from({ length: 7 }, (_, i) => ({ op: "add_node", id: `n${i}`, label: `N${i}` }));
    expect(say(many)).toBe("added nodes N0, N1, N2, N3, N4 and 2 more");
  });

  it("counts an edge between two removed nodes once", () => {
    expect(say([{ op: "remove_node", id: "auth" }, { op: "remove_node", id: "db" }])).toBe("removed nodes Auth service (and 2 edges), Database");
  });

  it("doesn't call something the same ops remove moved", () => {
    expect(say([{ op: "move", id: "api", x: 1, y: 1 }, { op: "remove_node", id: "api" }])).toBe("removed node API (and 1 edge)");
  });

  it("leaves out updates to things the same ops added, and changes to nothing", () => {
    expect(say([{ op: "add_node", id: "x", label: "X" }, { op: "update_node", id: "x", label: "Y" }])).toBe("added node Y");
    expect(say([{ op: "update_node", id: "api", label: "API" }, { op: "move", id: "api", x: 0 }])).toBe("");
  });
});
