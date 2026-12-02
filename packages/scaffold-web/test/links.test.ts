import { Marked } from "marked";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LINK_SCHEMES, linkHref, linkRoute } from "../src/links";
import { markdownLinks } from "../src/markdown-links";

// linkRoute applies a link to the current route, which it reads from the URL hash.
beforeEach(() => {
  vi.stubGlobal("location", { hash: "" });
});

const render = (md: string) => new Marked(markdownLinks).parse(md, { async: false }) as string;

// Names an object literal would resolve through its prototype. Schemes are lowercased before the
// lookup, so `constructor` (in any case) is the one that reached a built-in through the old object.
const BUILT_INS = ["constructor", "CONSTRUCTOR", "valueOf", "toString", "hasOwnProperty", "__proto__", "isPrototypeOf", "toLocaleString"];

describe("link schemes", () => {
  it("lists only the schemes the app registers", () => {
    expect(LINK_SCHEMES).toEqual(["task", "space"]);
  });

  it("opens task and space links in the app", () => {
    expect(linkRoute("task://WEB-12")?.task).toBe("WEB-12");
    expect(linkRoute("space://web")).toMatchObject({ view: "space", space: "WEB" });
    expect(linkRoute("space://spc_123")).toBeNull();
    expect(linkRoute("doc://x")).toBeNull();
  });

  it.each(BUILT_INS)("treats %s:// as an unknown scheme", (scheme) => {
    expect(linkRoute(`${scheme}://y`)).toBeNull();
    expect(linkHref(`${scheme}://y`)).toBeNull();
  });

  it.each(BUILT_INS)("renders a markdown link to %s:// as an ordinary link, without throwing", (scheme) => {
    const html = render(`see [x](${scheme}://y) and ${scheme}://y`);
    expect(html).not.toContain("data-link");
    expect(html).toContain(`href="${scheme}://y"`);
  });
});

describe("markdown links", () => {
  it("keeps the author's link title and falls back to the URI", () => {
    expect(render(`[the API](task://WEB-12 "API work")`)).toContain(`data-link="task://WEB-12" title="API work"`);
    expect(render(`[the API](task://WEB-12)`)).toContain(`data-link="task://WEB-12" title="task://WEB-12"`);
  });
});
