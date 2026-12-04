// DIAG-5: Mermaid import (the flowchart subset) and export, and round trips between them.
import { ScaffoldError } from "@scaffold/platform-core";
import { describe, expect, it } from "vitest";
import { diagramMermaid, importMermaid, parseDiagram, type DiagramDocument } from "../src/index.js";

/** An imported flowchart as a diagram document (what create_diagram stores, before placement). */
function toDoc(text: string): DiagramDocument {
  const { nodes, edges, groups } = importMermaid(text);
  return parseDiagram(JSON.stringify({ format: "scaffold-diagram", version: 1, nodes, edges, groups }));
}

/** What a round trip must keep: nodes, edges, labels and groups (ids of edges are made up on import). */
function meaning(doc: DiagramDocument) {
  return {
    nodes: doc.nodes.map(({ id, label, kind, group }) => ({ id, label, kind: kind === "database" ? kind : undefined, group })).sort(byId),
    edges: doc.edges.map(({ from, to, label, bidirectional }) => ({ from, to, label, bidirectional: bidirectional ?? false })),
    groups: doc.groups.map(({ id, label, parent }) => ({ id, label, parent })).sort(byId),
  };
}

/** The export writes nodes group by group, so order isn't kept; compare by id. */
const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);

function refused(text: string): ScaffoldError {
  try {
    importMermaid(text);
  } catch (e) {
    expect(e).toBeInstanceOf(ScaffoldError);
    expect((e as ScaffoldError).code).toBe("VALIDATION");
    expect((e as ScaffoldError).hint).toBeTruthy();
    return e as ScaffoldError;
  }
  throw new Error("expected the import to fail");
}

describe("importMermaid", () => {
  it("reads nodes, shapes, edges with labels, subgraphs and comments", () => {
    const result = importMermaid(`%% a comment
flowchart LR
  %%{init: {"theme": "dark"}}%%
  subgraph server[Server process]
    api(HTTP API)
    mcp(["MCP endpoint"])
  end
  db[(Database)]
  web{{Web app}}
  web -->|HTTP /api| api
  api -- reads/writes --> db
  mcp -.-> api; api ==> db
  web <--> mcp
`);
    expect(result.direction).toBe("LR");
    expect(result.groups).toEqual([{ id: "server", label: "Server process" }]);
    expect(result.nodes).toEqual([
      { id: "api", label: "HTTP API", group: "server" },
      { id: "mcp", label: "MCP endpoint", group: "server" },
      { id: "db", label: "Database", kind: "database" },
      { id: "web", label: "Web app" },
    ]);
    expect(result.edges).toEqual([
      { id: "web-api", from: "web", to: "api", label: "HTTP /api" },
      { id: "api-db", from: "api", to: "db", label: "reads/writes" },
      { id: "mcp-api", from: "mcp", to: "api" },
      { id: "api-db-2", from: "api", to: "db" },
      { id: "web-mcp", from: "web", to: "mcp", bidirectional: true },
    ]);
  });

  it("reads chains, &, bare ids, nested and titled subgraphs, and entity codes", () => {
    const result = importMermaid(`graph
a & b --> c --> d
subgraph "Outer box"
  subgraph inner
    c
  end
  d["say #quot;hi#quot;<br>twice"]
end
`);
    expect(result.direction).toBe("TB");
    expect(result.groups).toEqual([
      { id: "Outer-box", label: "Outer box" },
      { id: "inner", label: "inner", parent: "Outer-box" },
    ]);
    expect(result.nodes).toEqual([
      { id: "a", label: "a" },
      { id: "b", label: "b" },
      { id: "c", label: "c", group: "inner" },
      { id: "d", label: 'say "hi"\ntwice', group: "Outer-box" },
    ]);
    expect(result.edges.map((e) => `${e.from}>${e.to}`)).toEqual(["a>c", "b>c", "c>d"]);
  });

  it("refuses what it doesn't read, naming the line", () => {
    expect(refused("sequenceDiagram\n  a->>b: hi").message).toMatch(/^Mermaid line 1 \(sequenceDiagram\): only Mermaid flowcharts/);
    expect(refused("flowchart TD\n  a --> b\n  style a fill:#f9f").message).toMatch(/^Mermaid line 3 \(style a fill:#f9f\): style lines/);
    expect(refused("flowchart TD\n  a:::hot --> b").message).toMatch(/^Mermaid line 2 .*::: classes/);
    expect(refused("flowchart TD\n  a ~~~ b").message).toMatch(/invisible link/);
    expect(refused("flowchart TD\n  a -> b").message).toMatch(/^Mermaid line 2 .*expected a link such as --> or a node at "-> b"/);
    expect(refused("flowchart TD\n  a[unclosed --> b").message).toMatch(/couldn't find the end of node "a"/);
    expect(refused("flowchart TD\n  subgraph s\n  a\n").message).toMatch(/^Mermaid line 2 .*subgraph "s" is never closed/);
    expect(refused("flowchart TD\n  end").message).toMatch(/"end" without a subgraph/);
    expect(refused("flowchart TD\n  subgraph s\n  a\n  end\n  a --> s").message).toMatch(/^Mermaid line 5 .*"s" is a subgraph/);
    expect(refused("flowchart TD\n  a <-- b").message).toMatch(/must end with ">"/);
    expect(refused("").message).toMatch(/empty/);
    expect(refused(`flowchart TD\n  a["${"x".repeat(201)}"]`).message).toMatch(/at most 200/);
  });

  it("refuses more than one import's worth of things", () => {
    const lines = ["flowchart TD", ...Array.from({ length: 501 }, (_, i) => `n${i}`)];
    expect(refused(lines.join("\n")).message).toMatch(/501 nodes, edges and subgraphs/);
  });
});

describe("diagramMermaid", () => {
  const doc = parseDiagram(
    JSON.stringify({
      format: "scaffold-diagram",
      version: 1,
      groups: [{ id: "server", label: "Server", description: "The one Node process." }],
      nodes: [
        { id: "api", label: "HTTP API", kind: "service", group: "server", description: "Hono routes.\n\nBearer auth.", links: ["file://packages/scaffold-server"] },
        { id: "token-store", label: 'Tokens "hashed"', kind: "database", tags: ["secret"] },
        { id: "end", label: "End" },
      ],
      edges: [
        { id: "e1", from: "api", to: "token-store", label: "reads", kind: "reads" },
        { id: "e2", from: "api", to: "end", bidirectional: true },
      ],
    }),
  );

  it("writes nodes, groups and edges as a flowchart, the rest as %% comments", () => {
    const shown = new Map([["file://packages/scaffold-server", { shown: "file://packages/scaffold-server", title: null, missing: false }]]);
    expect(diagramMermaid(doc, { title: "Overview", uri: "doc://arch/overview", version: 3 }, shown)).toBe(`flowchart TD
  %% Overview (doc://arch/overview), version 3
  %% group server description:
  %%   The one Node process.
  subgraph server["Server"]
    %% node api: kind service; links file://packages/scaffold-server
    %% node api description:
    %%   Hono routes.
    %%
    %%   Bearer auth.
    api["HTTP API"]
  end
  %% node token_store: id token-store; tags secret
  token_store[("Tokens #quot;hashed#quot;")]
  %% node end_: id end
  end_["End"]
  %% edge: id e1; kind reads
  api -->|"reads"| token_store
  api <--> end_`);
  });

  it("exports what imports back to the same nodes, edges, labels and groups", () => {
    const back = toDoc(diagramMermaid(doc));
    expect(back.nodes.map((n) => n.id)).toEqual(["api", "token_store", "end_"]);
    const renamed = { "token-store": "token_store", end: "end_" } as Record<string, string>;
    const expected = meaning(doc);
    expected.nodes = expected.nodes.map((n) => ({ ...n, id: renamed[n.id] ?? n.id }));
    expected.edges = expected.edges.map((e) => ({ ...e, from: renamed[e.from] ?? e.from, to: renamed[e.to] ?? e.to }));
    expect(meaning(back)).toEqual(expected);
  });
});

describe("round trip", () => {
  it("import, export, import keeps nodes, edges, labels and groups", () => {
    const source = `flowchart TD
  subgraph platform[Platform layer]
    subgraph core[platform-core]
      actors[Actors]
      activity([Activity log])
    end
    mcp[platform-mcp]
  end
  db[(SQLite or Postgres)]
  web["Web app: React #amp; Vite"]
  web -->|"HTTP /api"| mcp
  mcp --> actors & activity
  actors -- stores in --> db
  activity <-->|"reads #quot;and#quot; writes"| db
  db --- web`;
    const first = toDoc(source);
    const exported = diagramMermaid(first);
    const second = toDoc(exported);
    expect(meaning(second)).toEqual(meaning(first));
    expect(second.nodes.find((n) => n.id === "web")!.label).toBe("Web app: React & Vite");
    expect(second.edges.find((e) => e.bidirectional)!.label).toBe('reads "and" writes');
    // And the export of the re-import is the same text.
    expect(diagramMermaid(second)).toBe(exported);
  });
});

/** Import, export, import: the second import means the same as the first, and exports to the same text. */
function roundTrip(source: string): DiagramDocument {
  const first = toDoc(source);
  const exported = diagramMermaid(first);
  const second = toDoc(exported);
  expect(meaning(second)).toEqual(meaning(first));
  expect(diagramMermaid(second)).toBe(exported);
  return second;
}

/** A diagram document from its parts, for exports. */
function docOf(parts: Pick<DiagramDocument, "nodes" | "edges" | "groups">): DiagramDocument {
  return parseDiagram(JSON.stringify({ format: "scaffold-diagram", version: 1, ...parts }));
}

describe("round trips the PR #65 review found", () => {
  it("exports ids the import reads as title or accessibility lines so they import back", () => {
    const doc = docOf({
      groups: [{ id: "title", label: "Title group" }],
      nodes: [
        { id: "accTitle", label: "A", group: "title" },
        { id: "accDescr", label: "B" },
      ],
      edges: [{ id: "e1", from: "accTitle", to: "accDescr" }],
    });
    const exported = diagramMermaid(doc);
    expect(exported).toContain('subgraph title_["Title group"]');
    expect(exported).toContain("accTitle_ --> accDescr_");
    const back = toDoc(exported);
    expect(back.groups.map((g) => g.id)).toEqual(["title_"]);
    expect(meaning(back).nodes).toEqual([
      { id: "accDescr_", label: "B", kind: undefined, group: undefined },
      { id: "accTitle_", label: "A", kind: undefined, group: "title_" },
    ]);
    expect(back.edges.map(({ from, to }) => [from, to])).toEqual([["accTitle_", "accDescr_"]]);
  });

  it("keeps a renamed id that needs a suffix within 64 characters", () => {
    const readable = `${"a".repeat(62)}_b`;
    const mangled = `${"a".repeat(62)}-b`;
    const doc = docOf({
      groups: [],
      nodes: [
        { id: readable, label: "Readable" },
        { id: mangled, label: "Mangled" },
      ],
      edges: [{ id: "e1", from: readable, to: mangled }],
    });
    const back = toDoc(diagramMermaid(doc));
    const ids = back.nodes.map((n) => n.id);
    expect(ids).toEqual([readable, `${"a".repeat(62)}_2`]);
    for (const id of ids) expect(id.length).toBeLessThanOrEqual(64);
    expect(back.edges.map(({ from, to }) => [from, to])).toEqual([ids]);
  });

  it("gives a title-only subgraph an id no node uses, however late the node comes", () => {
    const source = `flowchart TD
  subgraph "API"
    handler[Handler]
  end
  subgraph API Layer
    subgraph "Inner"
      x
    end
  end
  API[API node] --> handler
  Inner --> x`;
    const doc = toDoc(source);
    expect(doc.groups).toEqual([
      { id: "API-2", label: "API" },
      { id: "API-Layer", label: "API Layer" },
      { id: "Inner-2", label: "Inner", parent: "API-Layer" },
    ]);
    expect(doc.nodes.find((n) => n.id === "handler")!.group).toBe("API-2");
    expect(doc.nodes.find((n) => n.id === "x")!.group).toBe("Inner-2");
    expect(doc.nodes.find((n) => n.id === "API")!.label).toBe("API node");
    // The export writes "API-2" as API_2 (Mermaid ids hold no "-"), which then round-trips as it is.
    const back = roundTrip(diagramMermaid(doc));
    expect(back.groups).toEqual([
      { id: "API_2", label: "API" },
      { id: "API_Layer", label: "API Layer" },
      { id: "Inner_2", label: "Inner", parent: "API_Layer" },
    ]);
    expect(back.nodes.find((n) => n.id === "handler")!.group).toBe("API_2");
  });

  it("keeps a literal <br> in a label as text, not a line break", () => {
    const doc = docOf({ groups: [], nodes: [{ id: "a", label: "use <br> tags" }, { id: "b", label: "two\nlines" }], edges: [{ id: "e1", from: "a", to: "b", label: "a < b" }] });
    const exported = diagramMermaid(doc);
    expect(exported).toContain('a["use #lt;br> tags"]');
    const back = toDoc(exported);
    expect(back.nodes.map((n) => n.label)).toEqual(["use <br> tags", "two\nlines"]);
    expect(back.edges[0]!.label).toBe("a < b");
    roundTrip(exported);
  });

  it("reads an inline label with an arrow inside quotes", () => {
    const doc = roundTrip(`flowchart TD
  a -- "x --> y" --> b
  b == "p ==> q" ==> c`);
    expect(doc.edges.map(({ from, to, label }) => [from, to, label])).toEqual([
      ["a", "b", "x --> y"],
      ["b", "c", "p ==> q"],
    ]);
  });

  it("reads a semicolon inside an unquoted inline label as part of the label", () => {
    const doc = roundTrip(`flowchart TD
  a -- uses #quot;x#quot; --> b; b -. one; two .-> c
  c <-- both; ways --> a`);
    expect(doc.edges.map(({ from, to, label, bidirectional }) => [from, to, label, bidirectional ?? false])).toEqual([
      ["a", "b", 'uses "x"', false],
      ["b", "c", "one; two", false],
      ["c", "a", "both; ways", true],
    ]);
  });
});
