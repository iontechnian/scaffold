import { describe, expect, it } from "vitest";
import type { DocNode } from "../src/api";
import { planDrop } from "../src/components/docs/tree-drop";

const node = (id: string, position: number, children: DocNode[] = []): DocNode => ({ id, slug: id, uri: `doc://k/${id}`, kind: "markdown", title: id, position, version: 1, child_count: children.length, children });

// a(1024) [a1(1024), a2(2048)], b(2048), c(2049)
const tree = () => [node("a", 1024, [node("a1", 1024), node("a2", 2048)]), node("b", 2048), node("c", 2049)];

describe("planDrop", () => {
  it("places a page between its new neighbours", () => {
    expect(planDrop(tree(), "a2", "a", "after")).toEqual([{ id: "a2", parent: null, position: 1536 }]);
    expect(planDrop(tree(), "c", "a", "before")).toEqual([{ id: "c", parent: null, position: 0 }]);
    expect(planDrop(tree(), "a", "c", "after")).toEqual([{ id: "a", parent: null, position: 3073 }]);
    expect(planDrop(tree(), "b", "a1", "after")).toEqual([{ id: "b", parent: "a", position: 1536 }]);
  });

  it("nests a page last under another", () => {
    expect(planDrop(tree(), "c", "b", "inside")).toEqual([{ id: "c", parent: "b" }]);
    expect(planDrop(tree(), "a2", "a", "inside")).toEqual([]);
    expect(planDrop(tree(), "a1", "a", "inside")).toEqual([{ id: "a1", parent: "a" }]);
  });

  it("renumbers the siblings when there is no room between the neighbours", () => {
    expect(planDrop(tree(), "a", "b", "after")).toEqual([
      { id: "b", parent: null, position: 1024 },
      { id: "a", parent: null, position: 2048 },
      { id: "c", parent: null, position: 3072 },
    ]);
  });

  it("refuses a drop onto itself or into its own subtree, and skips drops that change nothing", () => {
    expect(planDrop(tree(), "a", "a", "inside")).toBeNull();
    expect(planDrop(tree(), "a", "a1", "after")).toBeNull();
    expect(planDrop(tree(), "a", "b", "before")).toEqual([]);
    expect(planDrop(tree(), "b", "a", "after")).toEqual([]);
    expect(planDrop(tree(), "x", "a", "after")).toBeNull();
  });
});

describe("planDrop and archived docs (DOCS-14)", () => {
  const archived = { ...node("old", 2048, [node("kid", 1024)]), archived: true };
  const tree = [node("a", 1024), archived];

  it("refuses a drop inside an archived doc, or beside a doc under one: the server refuses an archived parent", () => {
    expect(planDrop(tree, "a", "old", "inside")).toBeNull();
    expect(planDrop(tree, "a", "kid", "before")).toBeNull();
  });

  it("still moves an archived doc itself, and into a doc under one", () => {
    expect(planDrop(tree, "old", "a", "before")).toEqual([{ id: "old", parent: null, position: 0 }]);
    expect(planDrop(tree, "a", "kid", "inside")).toEqual([{ id: "a", parent: "kid" }]);
  });
});
