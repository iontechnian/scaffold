import { describe, expect, it } from "vitest";
import type { DocNode } from "../src/api";
import { docNoun, findDoc, pageCount, showsRemoved } from "../src/components/docs/doc-subtree";

const node = (slug: string, children: DocNode[] = [], archived = false): DocNode => ({
  id: `doc_${slug}`,
  slug,
  uri: `doc://arch/${slug}`,
  kind: "markdown",
  title: slug,
  position: 0,
  version: 1,
  child_count: children.length,
  children,
  ...(archived ? { archived: true } : {}),
});

const tree = [node("overview", [node("auth", [node("tokens")]), node("storage", [], true)]), node("notes")];

describe("a doc's place in its tree", () => {
  it("finds a nested doc with its parent and every descendant", () => {
    const place = findDoc(tree, "doc_auth")!;
    expect(place.parent?.slug).toBe("overview");
    expect(place.descendants.map((d) => d.slug)).toEqual(["tokens"]);
    expect(findDoc(tree, "doc_overview")!.descendants.map((d) => d.slug)).toEqual(["auth", "tokens", "storage"]);
  });

  it("has no parent at the top level, and is null when missing", () => {
    expect(findDoc(tree, "doc_notes")!.parent).toBeNull();
    expect(findDoc(tree, "doc_gone")).toBeNull();
  });

  it("knows when the open doc is the removed one or under it, by slug or id", () => {
    const place = findDoc(tree, "doc_auth")!;
    expect(showsRemoved(place, "auth")).toBe(true);
    expect(showsRemoved(place, "doc_tokens")).toBe(true);
    expect(showsRemoved(place, "overview")).toBe(false);
    expect(showsRemoved(place, undefined)).toBe(false);
  });

  it("words counts and kinds", () => {
    expect(pageCount(1)).toBe("1 page");
    expect(pageCount(0)).toBe("0 pages");
    expect(docNoun("diagram")).toBe("diagram");
    expect(docNoun("file")).toBe("file");
    expect(docNoun("markdown")).toBe("page");
  });
});
