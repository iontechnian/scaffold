import { describe, expect, it } from "vitest";
import type { DocPage } from "../src/api/types";
import { blockOfDoc, blockSection, embedBlockIds, embeddedDocLinks, embedMarkdown, isEmbedded, ownerRoute, parseBlockSection } from "../src/diagram-blocks";

const diagram = { uri: "doc://arch/auth-flow", stable_uri: "doc://arch/doc_abc", title: "Flow", used: true };

describe("diagram blocks", () => {
  it("numbers repeated embeds of the same target, as the server does", () => {
    expect(embedBlockIds(["doc://arch/doc_a", "doc://arch/flow#node=x", "doc://arch/doc_a", "doc://doc_a"])).toEqual(["doc_a", "flow", "doc_a-2", "doc_a-3"]);
  });

  it("round-trips a block section with and without a selection", () => {
    expect(parseBlockSection(blockSection("doc_a", "node=api"))).toEqual({ block: "doc_a", fragment: "node=api" });
    expect(parseBlockSection(blockSection("doc_a"))).toEqual({ block: "doc_a", fragment: null });
    expect(parseBlockSection("setup")).toBeNull();
    expect(parseBlockSection(undefined)).toBeNull();
  });

  it("matches a block to its doc by id or slug, repeats included", () => {
    expect(blockOfDoc("doc_a-2", { id: "doc_a" })).toBe(true);
    expect(blockOfDoc("flow", { id: "doc_a", slug: "flow" })).toBe(true);
    expect(blockOfDoc("doc_b", { id: "doc_a", slug: "flow" })).toBe(false);
  });

  it("opens an owned diagram's link on its page, at its block, keeping a #node=", () => {
    const owned = { id: "doc_abc", owner: "doc://arch/auth" } as DocPage;
    expect(ownerRoute(owned, "node=api")).toEqual({ collection: "arch", doc: "auth", section: "block=doc_abc:node=api" });
    expect(ownerRoute(owned, undefined)?.section).toBe("block=doc_abc");
    expect(ownerRoute({ id: "doc_x" } as DocPage, "node=api")).toBeNull();
  });

  it("finds embeds by their stable or readable link, not plain links", () => {
    expect(embeddedDocLinks("see [it](doc://arch/doc_abc) and ![F](doc://arch/x#node=a)")).toEqual(["doc://arch/x#node=a"]);
    expect(isEmbedded(diagram, "![Flow](doc://arch/doc_abc)")).toBe(true);
    expect(isEmbedded(diagram, "text\n\n![Other caption](doc://arch/auth-flow#node=api)")).toBe(true);
    expect(isEmbedded(diagram, "[Flow](doc://arch/doc_abc)")).toBe(false);
    expect(isEmbedded(diagram, "![Flow](doc://other/auth-flow)")).toBe(false);
  });

  it("writes the embed as the server does, escaping brackets in the title", () => {
    expect(embedMarkdown("A [draft]", "doc://arch/doc_abc")).toBe("![A \\[draft\\]](doc://arch/doc_abc)");
    expect(isEmbedded(diagram, embedMarkdown("A [draft]", "doc://arch/doc_abc"))).toBe(true);
  });
});
