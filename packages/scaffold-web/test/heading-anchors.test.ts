import { describe, expect, it } from "vitest";
import type { OutlineEntry } from "../src/api";
import { matchHeadings, type RenderedHeading } from "../src/components/docs/heading-anchors";

const entry = (slug: string, title: string, level = 2): OutlineEntry => ({ slug, title, level, size: 10 });
const h = (text: string, level = 2, nested = false): RenderedHeading => ({ level, text, nested });

describe("matchHeadings", () => {
  it("skips a heading in a quote before a real one, so later slugs stay put", () => {
    // > ## Note\n\n## Setup\n\n## Use: the server's outline has only Setup and Use.
    const outline = [entry("setup", "Setup"), entry("use", "Use")];
    expect(matchHeadings([h("Note", 2, true), h("Setup"), h("Use")], outline).map((e) => e?.slug ?? null)).toEqual([null, "setup", "use"]);
  });

  it("skips a nested heading that has the same text as a real one", () => {
    const outline = [entry("setup", "Setup")];
    expect(matchHeadings([h("Setup", 2, true), h("Setup")], outline).map((e) => e?.slug ?? null)).toEqual([null, "setup"]);
  });

  it("skips a raw HTML heading the server doesn't count, by level and text", () => {
    const outline = [entry("intro", "Intro", 1), entry("setup", "Setup")];
    expect(matchHeadings([h("Intro", 1), h("Raw", 2), h("Setup")], outline).map((e) => e?.slug ?? null)).toEqual(["intro", null, "setup"]);
  });

  it("pairs repeated headings in order and ignores markdown marks and case", () => {
    const outline = [entry("api", "The `API` & **you**"), entry("notes", "Notes", 3), entry("notes-2", "Notes", 3)];
    expect(matchHeadings([h("The API & you"), h("notes", 3), h("Notes", 3)], outline).map((e) => e?.slug ?? null)).toEqual(["api", "notes", "notes-2"]);
  });

  it("doesn't let an outline entry it can't find hold up the ones after it", () => {
    const outline = [entry("odd", "Odd"), entry("next", "Next")];
    expect(matchHeadings([h("Something else"), h("Next")], outline).map((e) => e?.slug ?? null)).toEqual([null, "next"]);
  });
});
