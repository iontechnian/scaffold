// DIAG-1: #node= and #edge= fragments of doc:// links to a diagram, pure.
import { describe, expect, it } from "vitest";
import { diagramFragments, parseDiagram } from "../src/index.js";

const doc = parseDiagram(
  JSON.stringify({
    format: "scaffold-diagram",
    version: 1,
    nodes: [
      { id: "api", label: "API" },
      { id: "db", label: "Database" },
    ],
    edges: [
      { id: "api-db", from: "api", to: "db" },
      { id: "named", from: "db", to: "api", label: "replicates" },
      { id: "blank", from: "api", to: "db", label: "   " },
    ],
    groups: [{ id: "server", label: "Server" }],
  }),
);

describe("diagramFragments", () => {
  const resolve = diagramFragments(doc);

  it("resolves a node to its label and an edge to its label or its nodes' labels", () => {
    expect(resolve("node=api")).toEqual({ fragment: "node=api", kind: "diagram-node", title: "API" });
    expect(resolve("edge=named")).toEqual({ fragment: "edge=named", kind: "diagram-edge", title: "replicates" });
    expect(resolve("edge=api-db")).toEqual({ fragment: "edge=api-db", kind: "diagram-edge", title: "API -> Database" });
    expect(resolve("edge=blank")?.title).toBe("API -> Database");
  });

  it("treats missing ids, other case and other forms as missing", () => {
    for (const f of ["node=nope", "node=API", "edge=api", "node=", "api", "group=server", "heading"]) expect(resolve(f)).toBeNull();
  });

  it("finds nothing in a diagram that can't be read", () => {
    expect(diagramFragments(null)("node=api")).toBeNull();
  });
});
