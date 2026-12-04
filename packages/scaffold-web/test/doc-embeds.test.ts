// DIAG-8: docs embedded in markdown (`![caption](doc://...)`): which links embed, and the placeholder the renderer leaves.
import { Marked } from "marked";
import { describe, expect, it } from "vitest";
import { embedTarget } from "../src/doc-embeds";
import { markdownLinks } from "../src/markdown-links";

const render = (md: string) => new Marked(markdownLinks).parse(md, { async: false }) as string;

describe("embedTarget", () => {
  it("reads a doc by slug, by id in a collection, or by id alone, with its fragment", () => {
    expect(embedTarget("doc://Arch/System-Overview")).toEqual({ doc: "system-overview", collection: "arch", fragment: null });
    expect(embedTarget("doc://arch/doc_1abc#node=api")).toEqual({ doc: "doc_1abc", collection: "arch", fragment: "node=api" });
    expect(embedTarget(" doc://doc_1abc ")).toEqual({ doc: "doc_1abc", fragment: null });
  });

  it("refuses collections, other schemes and malformed links", () => {
    for (const uri of ["doc://arch/", "doc://arch", "task://WEB-1", "doc://arch/a/b", "doc://arch/bad_slug"]) expect(embedTarget(uri)).toBeNull();
  });
});

describe("markdown with an embedded doc", () => {
  it("leaves a placeholder holding a link to the doc, with the caption", () => {
    const html = render('See ![How requests flow](doc://arch/system-overview#node=api "Flow")');
    expect(html).toContain('<span class="doc-embed" data-embed="doc://arch/system-overview#node=api" data-caption="How requests flow">');
    expect(html).toMatch(/<a href="#[^"]*" data-link="doc:\/\/arch\/system-overview#node=api" title="Flow">How requests flow<\/a><\/span>/);
  });

  it("shows the link itself without a caption, and leaves collections and plain links alone", () => {
    expect(render("![](doc://arch/flow)")).toContain('data-link="doc://arch/flow" title="doc://arch/flow">doc://arch/flow</a>');
    expect(render("![x](doc://arch/)")).not.toContain("data-embed");
    expect(render("[x](doc://arch/flow)")).not.toContain("data-embed");
    expect(render("`![x](doc://arch/flow)`")).not.toContain("data-embed");
  });

  it("shows an embed inside a link as its caption, so the canvas never sits in an <a>", () => {
    const html = render("[![The flow](doc://arch/flow)](https://example.com)");
    expect(html).not.toContain("data-embed");
    expect(html).toContain('<a href="https://example.com">The flow</a>');
  });

  it("escapes the caption", () => {
    expect(render('![a "b" <c>](doc://arch/flow)')).toContain('data-caption="a &quot;b&quot; &lt;c&gt;"');
  });
});
