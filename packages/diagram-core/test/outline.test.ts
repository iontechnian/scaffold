// DIAG-4: the outline, the compact text form agents read (diagram.md §5), and its one-node form.
import { describe, expect, it } from "vitest";
import { diagramJson, diagramOutline, firstSentence, nodeOutline, parseDiagram, type OutlineLink } from "../src/index.js";

const header = { title: "System overview", uri: "doc://arch/system-overview", version: 4 };

const overview = parseDiagram(
  JSON.stringify({
    format: "scaffold-diagram",
    version: 1,
    groups: [
      { id: "server", label: "Server", description: "The one Node process. It serves the API and MCP." },
      { id: "routes", label: "Routes", parent: "server" },
    ],
    nodes: [
      { id: "api", label: "HTTP API", kind: "service", group: "server", description: "Hono routes, bearer auth.\n\nMore detail here.", links: ["file://packages/scaffold-server", "task://WEB-9"] },
      { id: "tasks", label: "Task routes", group: "routes" },
      { id: "db", label: "SQLite or Postgres", kind: "database", description: "Kysely, dialect-neutral SQL.", tags: ["storage"] },
      { id: "web", label: "React app", kind: "ui" },
    ],
    edges: [
      { id: "web-api", from: "web", to: "api", label: "HTTP /api", kind: "calls" },
      { id: "api-db", from: "api", to: "db", kind: "writes", description: "Every mutation. In one transaction.", links: ["doc://arch/storage"] },
      { id: "sync", from: "db", to: "web", bidirectional: true },
    ],
  }),
);

const links = new Map<string, OutlineLink>([
  ["task://WEB-9", { shown: "task://WEB-9", title: "Auth middleware", missing: false }],
  ["doc://arch/storage", { shown: "doc://arch/storage", title: null, missing: true }],
]);

describe("diagramOutline", () => {
  it("lists groups with their nodes and subgroups, then ungrouped nodes, then edges", () => {
    expect(diagramOutline(overview, header, links)).toBe(
      [
        "Diagram: System overview (doc://arch/system-overview), version 4, 4 nodes, 3 edges, 2 groups",
        "",
        "[group server] Server: The one Node process.…",
        "  api (service): HTTP API. Hono routes, bearer auth.… links: file://packages/scaffold-server, task://WEB-9",
        "  [group routes] Routes",
        "    tasks: Task routes",
        "db (database): SQLite or Postgres. Kysely, dialect-neutral SQL. tags: storage",
        "web (ui): React app",
        "",
        "web -> api : HTTP /api (calls) [edge web-api]",
        "api -> db (writes). Every mutation.… links: doc://arch/storage (missing) [edge api-db]",
        "db <-> web [edge sync]",
      ].join("\n"),
    );
  });

  it("says how to start on an empty diagram, and uses singular counts", () => {
    const empty = parseDiagram(JSON.stringify({ format: "scaffold-diagram", version: 1, nodes: [] }));
    expect(diagramOutline(empty, header)).toBe("Diagram: System overview (doc://arch/system-overview), version 4, 0 nodes, 0 edges\n\n(empty: add nodes, edges and groups with edit_diagram)");
    const one = parseDiagram(JSON.stringify({ format: "scaffold-diagram", version: 1, nodes: [{ id: "a", label: "A" }] }));
    expect(diagramOutline(one, header).split("\n")[0]).toBe("Diagram: System overview (doc://arch/system-overview), version 4, 1 node, 0 edges");
  });

  it("shows links as stored when they weren't described", () => {
    expect(diagramOutline(overview, header)).toContain("links: file://packages/scaffold-server, task://WEB-9");
  });
});

describe("nodeOutline", () => {
  it("shows one node in full, its links with titles and its edges both ways", () => {
    const api = overview.nodes.find((n) => n.id === "api")!;
    expect(nodeOutline(overview, api, header, links)).toBe(
      [
        "Node api in diagram System overview (doc://arch/system-overview#node=api), version 4",
        "",
        "label: HTTP API",
        "kind: service",
        "group: server (Server)",
        "",
        "description:",
        "Hono routes, bearer auth.\n\nMore detail here.",
        "",
        "links:",
        "- file://packages/scaffold-server",
        "- task://WEB-9: Auth middleware",
        "",
        "outgoing:",
        "- api -> db (writes). Every mutation.… links: doc://arch/storage (missing) [edge api-db]",
        "",
        "incoming:",
        "- web -> api : HTTP /api (calls) [edge web-api]",
      ].join("\n"),
    );
  });

  it("counts a two-way edge both ways and says when there are none", () => {
    const web = overview.nodes.find((n) => n.id === "web")!;
    const text = nodeOutline(overview, web, header);
    expect(text).toContain("outgoing:\n- web -> api : HTTP /api (calls) [edge web-api]\n- db <-> web [edge sync]");
    expect(text).toContain("incoming:\n- db <-> web [edge sync]");
    const lone = parseDiagram(JSON.stringify({ format: "scaffold-diagram", version: 1, nodes: [{ id: "a", label: "A" }] }));
    expect(nodeOutline(lone, lone.nodes[0]!, header)).toContain("outgoing: none\n\nincoming: none");
  });
});

describe("firstSentence", () => {
  it("cuts at the first line break or sentence end, marking the cut", () => {
    expect(firstSentence("One. Two.")).toBe("One.…");
    expect(firstSentence("Only one.")).toBe("Only one.");
    expect(firstSentence("First line\nsecond line")).toBe("First line…");
    expect(firstSentence("v1.2 is out")).toBe("v1.2 is out");
    expect(firstSentence("  ")).toBe("");
    expect(firstSentence("x".repeat(300))).toBe(`${"x".repeat(200)}…`);
  });

  it("doesn't end a sentence at an abbreviation or before a lowercase word", () => {
    expect(firstSentence("Talks to the queue, e.g. Redis or SQS. Retries twice.")).toBe("Talks to the queue, e.g. Redis or SQS.…");
    expect(firstSentence("Postgres vs. SQLite (i.e. both). More.")).toBe("Postgres vs. SQLite (i.e. both).…");
    expect(firstSentence("Queues, workers, etc. and more. Then this.")).toBe("Queues, workers, etc. and more.…");
    expect(firstSentence("Queues, workers, etc. Then this.")).toBe("Queues, workers, etc.…");
    expect(firstSentence("Is it up? Yes.")).toBe("Is it up?…");
  });
});

describe("a stored group cycle", () => {
  it("writes the groups in it at the top level rather than leaving them out", () => {
    // Validation refuses a cycle, so build the document by hand, as a damaged stored one would be.
    const doc = {
      format: "scaffold-diagram",
      version: 1,
      groups: [
        { id: "a", label: "A", parent: "b" },
        { id: "b", label: "B", parent: "a" },
      ],
      nodes: [{ id: "n", label: "N", group: "a" }],
      edges: [],
      layout: { nodes: {}, groups: {} },
    } as unknown as Parameters<typeof diagramOutline>[0];
    const text = diagramOutline(doc, { title: "T", uri: "doc://arch/t", version: 1 });
    expect(text).toContain("[group a] A\n  n: N\n  [group b] B");
  });
});

describe("diagramJson", () => {
  it("leaves out the layout and shows links in their readable form", () => {
    const doc = parseDiagram(JSON.stringify({ format: "scaffold-diagram", version: 1, nodes: [{ id: "a", label: "A", links: ["task://tsk_1"] }], layout: { nodes: { a: { x: 1, y: 2 } } } }));
    const json = diagramJson(doc, new Map([["task://tsk_1", { shown: "task://WEB-1", title: "T", missing: false }]]));
    expect(json).toEqual({ format: "scaffold-diagram", version: 1, nodes: [{ id: "a", label: "A", links: ["task://WEB-1"] }], edges: [], groups: [] });
    expect(doc.nodes[0]!.links).toEqual(["task://tsk_1"]);
  });
});
