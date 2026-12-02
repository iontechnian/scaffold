// DOCS-5: a markdown page's headings, outline and sections (pure functions, no database).
import { ScaffoldError } from "@scaffold/platform-core";
import { describe, expect, it } from "vitest";
import { findSection, outline, parseSections, replaceSection, sectionAt } from "../src/index.js";

const slugs = (md: string) => parseSections(md).map((s) => s.slug);

describe("markdown sections", () => {
  it("reads ATX headings with their levels, closing #s and up to three spaces of indent", () => {
    const md = "# Title\n\nIntro.\n\n## Setup ##\n\nText.\n\n   ### Deep   \n\n#NotAHeading\n\n    # indented code\n\n####### seven\n\n#\n";
    expect(parseSections(md).map((s) => [s.slug, s.title, s.level])).toEqual([
      ["title", "Title", 1],
      ["setup", "Setup", 2],
      ["deep", "Deep", 3],
      ["section", "", 1],
    ]);
  });

  it("ignores # lines inside fenced code blocks, of either fence and any length", () => {
    const md = [
      "# Real",
      "```bash",
      "# a shell comment",
      "```",
      "~~~~",
      "## not a heading",
      "~~~", // too short to close a ~~~~ fence
      "```",
      "# still code",
      "~~~~",
      "## After",
      "````md",
      "```",
      "# nested fence text",
      "```",
      "````",
      "## End",
    ].join("\n");
    expect(slugs(md)).toEqual(["real", "after", "end"]);
  });

  it("treats an unclosed fence as code to the end of the page", () => {
    expect(slugs("# A\n```\n# hidden\n")).toEqual(["a"]);
  });

  it("gives repeated headings unique slugs", () => {
    expect(slugs("## Notes\n## Notes\n## Notes 2\n## notes\n")).toEqual(["notes", "notes-2", "notes-2-2", "notes-3"]);
  });

  it("reads setext headings, multi-line ones included, but not a --- after a blank line, a list item or a quote", () => {
    const md = "Title\n=====\n\nSub\ntitle\n---\n\ntext\n\n---\n\n- item\n---\n\n> quote\n---\n\n***\n";
    expect(parseSections(md).map((s) => [s.slug, s.title, s.level])).toEqual([
      ["title", "Title", 1],
      ["sub-title", "Sub title", 2],
    ]);
  });

  it("skips HTML comments and drops link targets from heading titles", () => {
    const md = "<!--\n# commented out\n-->\n## See [the API](doc://arch/api) and ![logo](asset://ast_1)\n";
    expect(parseSections(md).map((s) => [s.slug, s.title])).toEqual([["see-the-api-and-logo", "See the API and logo"]]);
  });

  it("makes each section run to the next heading of the same or a higher level, and sizes it", () => {
    const md = "Preamble\n# A\na\n## A1\na1\n### A1x\nx\n## A2\na2\n# B\nb\n";
    const sections = parseSections(md);
    const text = (slug: string) => md.slice(findSection(md, slug).start, findSection(md, slug).end);
    expect(text("a")).toBe("# A\na\n## A1\na1\n### A1x\nx\n## A2\na2\n");
    expect(text("a1")).toBe("## A1\na1\n### A1x\nx\n");
    expect(text("b")).toBe("# B\nb\n");
    expect(outline(md).find((o) => o.slug === "a1")!.size).toBe("## A1\na1\n### A1x\nx\n".length);
    expect(sectionAt(sections, md.indexOf("x\n## A2"))!.slug).toBe("a1x");
    expect(sectionAt(sections, 0)).toBeNull();
  });

  it("handles CRLF line endings", () => {
    const md = "# A\r\ntext\r\n```\r\n# code\r\n```\r\nB\r\n---\r\n";
    expect(slugs(md)).toEqual(["a", "b"]);
  });

  it("finds sections in any case, and lists the valid slugs when one is missing", () => {
    const md = "# One\n## Two\n";
    expect(findSection(md, "TWO").slug).toBe("two");
    expect(findSection(md, "#two").slug).toBe("two");
    const err = (() => {
      try {
        findSection(md, "three");
      } catch (e) {
        return e as ScaffoldError;
      }
    })()!;
    expect(err.code).toBe("NOT_FOUND");
    expect(err.hint).toContain('"one", "two"');
    expect(() => findSection("no headings", "x")).toThrow(expect.objectContaining({ hint: expect.stringContaining("no headings") }));
  });

  it("replaces one section, subsections included, and keeps the rest as it was", () => {
    const md = "Intro\n\n# A\na\n\n## A1\na1\n\n# B\nb\n";
    expect(replaceSection(md, "a1", "## A1\nnew")).toBe("Intro\n\n# A\na\n\n## A1\nnew\n\n# B\nb\n");
    expect(replaceSection(md, "a", "# A\nall new\n\n\n")).toBe("Intro\n\n# A\nall new\n\n# B\nb\n");
    expect(replaceSection(md, "b", "# B renamed\nb2")).toBe("Intro\n\n# A\na\n\n## A1\na1\n\n# B renamed\nb2\n");
    expect(replaceSection("# B\nb", "b", "# B\nc")).toBe("# B\nc");
    expect(replaceSection(md, "a", "")).toBe("Intro\n\n# B\nb\n");
    // The second of two equal headings is addressed by its numbered slug.
    expect(replaceSection("# X\n1\n# X\n2\n", "x-2", "# X\nthree")).toBe("# X\n1\n# X\nthree\n");
  });
});
