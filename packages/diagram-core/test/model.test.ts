// DIAG-1: the diagram document's schema, migration and validation (docs/suite/diagram.md §2), pure.
import { ScaffoldError } from "@scaffold/platform-core";
import { describe, expect, it } from "vitest";
import { DIAGRAM_VERSION, emptyDiagram, MAX_DIAGRAM, migrateDiagram, parseDiagram, type DiagramDocument } from "../src/index.js";

const base = { format: "scaffold-diagram", version: 1 };
const parse = (doc: object) => parseDiagram(JSON.stringify(doc));

function refused(doc: object | string): ScaffoldError {
  try {
    parseDiagram(typeof doc === "string" ? doc : JSON.stringify(doc));
  } catch (e) {
    expect(e).toBeInstanceOf(ScaffoldError);
    expect((e as ScaffoldError).code).toBe("VALIDATION");
    expect((e as ScaffoldError).hint).toBeTruthy();
    return e as ScaffoldError;
  }
  throw new Error("expected the diagram to be refused");
}

const system: DiagramDocument = {
  format: "scaffold-diagram",
  version: 1,
  nodes: [
    { id: "api", label: "API", kind: "service", description: "HTTP API.", links: ["file://packages/scaffold-server", "task://TASKER-40"], group: "server", tags: ["core"] },
    { id: "db", label: "Database", kind: "database" },
    { id: "web", label: "Web app", group: "client" },
  ],
  edges: [
    { id: "web-api", from: "web", to: "api", label: "HTTP /api", kind: "calls" },
    { id: "api-db", from: "api", to: "db", kind: "writes", bidirectional: true, links: ["doc://arch/storage"] },
  ],
  groups: [
    { id: "server", label: "Server", parent: "deploy" },
    { id: "deploy", label: "Deployment" },
    { id: "client", label: "Client" },
  ],
  layout: {
    nodes: { api: { x: 0, y: 0, w: 160, h: 60, color: "#335" } },
    groups: { server: { x: -20, y: -20, w: 400, h: 200 } },
    edges: { "web-api": { points: [{ x: 1, y: 2 }], label_at: 0.5 } },
    viewport: { x: 0, y: 0, zoom: 1 },
  },
};

describe("the diagram schema", () => {
  it("accepts a full document and returns it unchanged", () => {
    expect(parse(system)).toEqual(system);
  });

  it("fills in edges, groups and layout when left out", () => {
    expect(parse({ ...base, nodes: [{ id: "a", label: "A" }] })).toEqual({ ...emptyDiagram(), nodes: [{ id: "a", label: "A" }] });
    expect(parse({ ...base, layout: { nodes: {} } }).layout).toEqual({ nodes: {}, groups: {}, edges: {} });
    expect(parse(base)).toEqual(emptyDiagram());
  });

  it("gives every parse its own defaults, so changing one diagram never leaks into the next", () => {
    const first = parse(base);
    first.layout.nodes.a = { x: 1, y: 2 };
    first.layout.groups.g = { x: 0, y: 0, w: 10, h: 10 };
    first.layout.edges.e = { label_at: 0.5 };
    first.nodes.push({ id: "a", label: "A" });
    first.edges.push({ id: "e", from: "a", to: "a" });
    first.groups.push({ id: "g", label: "G" });
    const second = parse({ ...base, layout: {} });
    expect(second.layout).toEqual({ nodes: {}, groups: {}, edges: {} });
    expect(parse(base)).toEqual(emptyDiagram());
  });

  it("trims edge labels and drops a blank one", () => {
    const nodes = [{ id: "a", label: "A" }];
    const edge = (label: string) => parse({ ...base, nodes, edges: [{ id: "e", from: "a", to: "a", label }] }).edges[0]!;
    expect(edge("  calls ").label).toBe("calls");
    expect(edge("   ").label).toBeUndefined();
    expect(JSON.stringify(edge("   "))).toBe('{"id":"e","from":"a","to":"a"}');
  });

  it("refuses links a browser would run or inline, naming where", () => {
    for (const uri of ["javascript://%0Aalert(1)", "JavaScript://x", "data://text/html,x", "vbscript://x"]) {
      const err = refused({ ...base, nodes: [{ id: "a", label: "A", links: [uri] }] });
      expect(err.message).toContain("nodes[0].links[0]");
      expect(err.message).toContain("aren't allowed");
    }
    expect(refused({ ...base, nodes: [{ id: "a", label: "A" }], edges: [{ id: "e", from: "a", to: "a", links: ["data://x"] }] }).message).toContain("edges[0].links[0]");
    expect(parse({ ...base, nodes: [{ id: "a", label: "A", links: ["https://example.com", "file://README.md", "doc://arch/x#node=a"] }] }).nodes[0]!.links).toHaveLength(3);
  });

  it("refuses misspelt and unknown fields instead of dropping them", () => {
    const err = refused({ ...base, nodes: [{ id: "api", lable: "API" }] });
    expect(err.message).toContain('nodes[0] (id "api"): Unrecognized key');
    expect(err.message).toContain('nodes[0].label (id "api")');
    const extra = refused({ ...base, nodes: [{ id: "api", label: "API", colour: "red" }] });
    expect(extra.message).toContain("colour");
    expect(refused({ ...base, extra: 1 }).message).toContain("extra");
  });

  it("refuses bad ids, empty labels, bad links and non-finite positions, naming where", () => {
    expect(refused({ ...base, nodes: [{ id: "has space", label: "X" }] }).hint).toContain("nodes[0].id");
    expect(refused({ ...base, nodes: [{ id: "a#b", label: "X" }] }).message).toContain("letters, digits");
    expect(refused({ ...base, nodes: [{ id: "a", label: "  " }] }).message).toContain('nodes[0].label (id "a")');
    expect(refused({ ...base, nodes: [{ id: "a", label: "A", links: ["not a link"] }] }).message).toContain("nodes[0].links[0]");
    expect(refused({ ...base, edges: [{ id: "e", from: "a" }] }).message).toContain('edges[0].to (id "e")');
    expect(refused({ ...base, nodes: [{ id: "a", label: "A" }], layout: { nodes: { a: { x: "1", y: 0 } } } }).message).toContain("layout.nodes.a.x");
    expect(refused({ ...base, layout: { viewport: { x: 0, y: 0, zoom: 0 } } }).message).toContain("layout.viewport.zoom");
  });

  it("refuses text that isn't a JSON object, and documents without the format or a known version", () => {
    expect(refused("{nope").message).toContain("isn't valid JSON");
    expect(refused("[]").message).toContain("JSON object");
    expect(refused({ version: 1 }).hint).toContain('"format": "scaffold-diagram"');
    expect(refused({ format: "scaffold-diagram" }).hint).toContain('"version": 1');
    expect(refused({ ...base, version: 1.5 }).message).toContain("whole number");
    expect(refused({ ...base, version: 2 }).message).toContain("reads up to version 1");
    expect(refused({ ...base, version: 2 }).hint).toContain(`write the diagram as version ${DIAGRAM_VERSION}`);
    expect(refused("x".repeat(MAX_DIAGRAM + 1)).message).toContain("the most a diagram holds");
  });
});

describe("migrateDiagram", () => {
  it("passes the current version through: version 1 is the only one so far", () => {
    expect(DIAGRAM_VERSION).toBe(1);
    const doc = { ...base, nodes: [] };
    expect(migrateDiagram(doc)).toBe(doc);
  });
});

describe("validateDiagram", () => {
  it("refuses an id used twice, across nodes, edges and groups", () => {
    const err = refused({ ...base, nodes: [{ id: "a", label: "A" }, { id: "a", label: "B" }] });
    expect(err.message).toBe('The id "a" is used by a node and a node.');
    expect(err.hint).toContain("another id");
    expect(refused({ ...base, nodes: [{ id: "a", label: "A" }], groups: [{ id: "a", label: "G" }] }).message).toBe('The id "a" is used by a node and a group.');
    expect(refused({ ...base, nodes: [{ id: "a", label: "A" }], edges: [{ id: "a", from: "a", to: "a" }] }).message).toBe('The id "a" is used by a node and an edge.');
  });

  it("refuses edges to missing nodes, naming the edge, the end and the nodes there are", () => {
    const err = refused({ ...base, nodes: [{ id: "api", label: "API" }], edges: [{ id: "e1", from: "api", to: "dbb" }] });
    expect(err.message).toBe('Edge "e1" goes to "dbb", which isn\'t a node of this diagram.');
    expect(err.hint).toContain('"dbb"');
    expect(err.hint).toContain("api");
    expect(refused({ ...base, edges: [{ id: "e1", from: "x", to: "y" }] }).message).toContain('goes from "x"');
  });

  it("refuses a node in a missing group and a group in a missing parent", () => {
    const node = refused({ ...base, nodes: [{ id: "a", label: "A", group: "nope" }], groups: [{ id: "g", label: "G" }] });
    expect(node.message).toContain('Node "a" is in group "nope"');
    expect(node.hint).toContain("g");
    expect(refused({ ...base, groups: [{ id: "g", label: "G", parent: "nope" }] }).message).toContain('Group "g" is inside group "nope"');
  });

  it("refuses groups nested in a cycle, naming it", () => {
    expect(refused({ ...base, groups: [{ id: "g", label: "G", parent: "g" }] }).message).toBe("Groups nest in a cycle: g -> g.");
    const err = refused({
      ...base,
      groups: [
        { id: "top", label: "Top", parent: "a" },
        { id: "a", label: "A", parent: "b" },
        { id: "b", label: "B", parent: "a" },
      ],
    });
    expect(err.message).toBe("Groups nest in a cycle: a -> b -> a.");
    expect(err.hint).toContain('group "a"');
    // Deep but acyclic nesting is fine.
    expect(() => parse({ ...base, groups: [{ id: "x", label: "X", parent: "y" }, { id: "y", label: "Y", parent: "z" }, { id: "z", label: "Z" }] })).not.toThrow();
  });

  it("refuses layout for ids the diagram lacks, but not nodes without layout", () => {
    expect(refused({ ...base, layout: { nodes: { ghost: { x: 0, y: 0 } } } }).message).toContain('layout.nodes has an entry for "ghost"');
    expect(refused({ ...base, nodes: [{ id: "a", label: "A" }], layout: { groups: { a: { x: 0, y: 0, w: 1, h: 1 } } } }).message).toContain("isn't a group");
    expect(refused({ ...base, layout: { edges: { e: {} } } }).hint).toContain('layout.edges["e"]');
    expect(parse({ ...base, nodes: [{ id: "a", label: "A" }] }).layout.nodes).toEqual({});
  });
});
