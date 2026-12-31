// DOCS-22: the `mermaid` block kind (docs/suite/docs.md §10, decisions.md D101): its type and length
// read from the text alone, get_doc's outline line, never checked on save, and search matching its text.
import { Scaffold } from "@scaffold/platform-core";
import { taskerModule } from "@scaffold/tasker-core";
import { afterEach, describe, expect, it } from "vitest";
import { type BlockDTO, blockKinds, docsModule, findBlocks, mermaidType, type OutlineEntry } from "../src/index.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

const fence = (body: string) => ["```mermaid", body, "```"].join("\n");

describe("parsing mermaid blocks", () => {
  const registry = blockKinds([]);

  it("reads the diagram type and its line count", () => {
    const [b] = findBlocks(fence("sequenceDiagram\n  A->>B: hi\n  B-->>A: hello"), registry);
    expect(b).toMatchObject({ kind: "mermaid", id: null, fields: { type: "sequenceDiagram", lines: 3 } });
    expect(b!.error).toBeUndefined();
    expect(registry.get("mermaid").describe(b!)).toBe("mermaid: sequenceDiagram, 3 lines");
  });

  it("finds the type after front matter, comments and directives, and keeps a bad diagram as text", () => {
    expect(mermaidType("---\ntitle: Flow\n---\n%% a comment\n%%{init: {}}%%\n\nflowchart LR\n  A --> B")).toBe("flowchart");
    expect(mermaidType("graph TD;A-->B")).toBe("graph");
    expect(mermaidType("stateDiagram-v2\n  [*] --> A")).toBe("stateDiagram-v2");
    expect(mermaidType("%% only a comment")).toBeNull();
    const [empty] = findBlocks(fence(""), registry);
    expect(registry.get("mermaid").describe(empty!)).toBe("mermaid: empty, 0 lines");
    const [bad] = findBlocks(fence("not a diagram -->"), registry);
    expect(bad!.error).toBeUndefined();
  });
});

describe("get_doc with mermaid blocks", () => {
  it("lists the block under its section, saves bad syntax unchecked, and search matches its text", async () => {
    const db = await freshDatabase();
    cleanups.push(db.drop);
    const svc = await Scaffold.open({ modules: [taskerModule, docsModule], databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
    cleanups.push(() => svc.close());
    const s = svc.services;
    await s.collections.createCollection({ key: "arch", name: "Architecture" });
    const content = ["# Flow", "", "## Build", "", fence("sequenceDiagram\n  Runner->>Agent: build\n  Agent-->>Runner: done"), "", fence("flowchart LR\n  A -->"), ""].join("\n");
    const doc = await s.docs.createDoc({ collection: "arch", title: "Flow", content });
    const read = await s.docs.getDoc(doc.id);
    expect(read.blocks as BlockDTO[]).toEqual([
      { id: null, kind: "mermaid", section: "build", line: 5, type: "sequenceDiagram", lines: 3 },
      { id: null, kind: "mermaid", section: "build", line: 11, type: "flowchart", lines: 2 },
    ]);
    const build = (read.outline as OutlineEntry[]).find((e) => e.slug === "build")!;
    expect(build.blocks!.map((b) => b.summary)).toEqual(["mermaid: sequenceDiagram, 3 lines", "mermaid: flowchart, 2 lines"]);
    const hits = await s.docSearch.searchDocs({ query: "Runner" });
    expect(hits.results.map((h) => h.uri)).toContain(doc.uri);
  });
});
