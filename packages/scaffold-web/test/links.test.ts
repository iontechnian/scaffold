import { Marked } from "marked";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultFilters } from "../src/filters";
import { followLink, LINK_SCHEMES, linkHref, linkRoute } from "../src/links";
import { routeHash } from "../src/route";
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
    expect(LINK_SCHEMES).toEqual(["task", "space", "list", "folder", "doc", "asset", "github-pr"]);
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

// Review round 2 (PR #29): word boundaries, `/` in targets, readable refs, hrefs from the link alone.
const links = (html: string) => [...html.matchAll(/data-link="([^"]*)"/g)].map((m) => m[1]);

describe("bare links in text", () => {
  it.each(["xtask://WEB-1", "foo_task://WEB-1", "étask://WEB-1", "subtask://WEB-1", "9space://WEB"])("doesn't link %s mid-word", (md) => {
    expect(links(render(`see ${md} now`))).toEqual([]);
    expect(links(render(md))).toEqual([]);
  });

  it("links at a boundary: start of text, after spaces, punctuation and markup", () => {
    expect(links(render("task://WEB-1"))).toEqual(["task://WEB-1"]);
    expect(links(render("see task://WEB-1."))).toEqual(["task://WEB-1"]);
    expect(links(render("(task://WEB-1) and space://web, then **task://WEB-2**"))).toEqual(["task://WEB-1", "space://web", "task://WEB-2"]);
  });

  it("keeps URIs in code as text", () => {
    expect(links(render("`task://WEB-1`"))).toEqual([]);
  });

  it("reads `/` as part of the target, so a path isn't cut at its first segment", () => {
    // Neither shipped scheme has paths, so task://WEB-1/x opens nothing and stays text as a whole,
    // rather than linking task://WEB-1 and leaving "/x" behind.
    expect(render("a task://WEB-1/x b")).not.toContain("data-link");
    expect(render("a task://WEB-1/x b")).toContain("task://WEB-1/x");
  });
});

describe("link targets", () => {
  it("uppercases readable task refs and keeps tsk_ ids, which the drawer replaces once loaded", () => {
    expect(linkRoute("task://web-12")?.task).toBe("WEB-12");
    expect(linkRoute("task://tsk_1m8r5tbpj0002z42m18")?.task).toBe("tsk_1m8r5tbpj0002z42m18");
  });

  it("has no screen for malformed targets", () => {
    for (const uri of ["task://WEB", "task://WEB-1/x", "task://-1", "space://WEB/x", "space://we-b"]) expect(linkRoute(uri)).toBeNull();
  });
});

describe("link hrefs", () => {
  it("are built from the link alone, not the view and filters on screen", () => {
    vi.stubGlobal("location", { hash: "#/view=mine&tag=x&q=stale&mode=list&sv=vw_1" });
    expect(linkRoute("task://WEB-1")).toMatchObject({ view: "mine", mode: "list", saved: "vw_1" });
    expect(linkHref("task://web-1")).toBe("#/view=all&task=WEB-1");
    expect(linkHref("space://web")).toBe("#/view=space&space=WEB");
    expect(render("task://WEB-1")).toContain(`href="#/view=all&amp;task=WEB-1"`);
  });
});

// DOCS-8: Docs' links open in the Docs section; asset images wait for a signed URL.
describe("doc and asset links", () => {
  it("opens collections, pages by slug or id, and sections", () => {
    expect(linkRoute("doc://arch/")).toMatchObject({ view: "docs", collection: "arch", doc: undefined });
    expect(linkRoute("doc://Arch/System-Overview#data-model")).toMatchObject({ view: "docs", collection: "arch", doc: "system-overview", section: "data-model" });
    expect(linkRoute("doc://arch/doc_1abc")).toMatchObject({ view: "docs", collection: "arch", doc: "doc_1abc" });
    expect(linkRoute("doc://doc_1abc")).toMatchObject({ view: "docs", collection: undefined, doc: "doc_1abc" });
    expect(linkRoute("asset://ast_1abc")).toMatchObject({ view: "docs", asset: "ast_1abc", doc: undefined });
    // The drawer closes: Docs replaces the board under it.
    location.hash = "#/view=all&task=WEB-1";
    expect(linkRoute("doc://arch/overview")?.task).toBeUndefined();
  });

  // DIAG-6: a diagram's node or arrow, selected and centred when the diagram opens.
  it("keeps a diagram's #node= and #edge= fragments as the section, case and all", () => {
    expect(linkRoute("doc://arch/system#node=apiServer")).toMatchObject({ view: "docs", collection: "arch", doc: "system", section: "node=apiServer" });
    expect(linkHref("doc://arch/system#edge=web-api")).toBe("#/view=docs&coll=arch&doc=system&sec=edge%3Dweb-api");
    expect(linkRoute("doc://arch/system#node=a b")).toBeNull();
    expect(linkRoute("doc://arch/system#group=server")).toMatchObject({ doc: "system", section: undefined });
    expect(links(render("see doc://arch/system#node=api."))).toEqual(["doc://arch/system#node=api"]);
  });

  it("counts following a link to the address already shown as a navigation, so the diagram centres again", () => {
    const dispatchEvent = vi.fn();
    vi.stubGlobal("HashChangeEvent", class extends Event {});
    vi.stubGlobal("window", { dispatchEvent });
    location.hash = "#/view=docs&coll=arch&doc=system&sec=node%3Dapi";
    expect(followLink("doc://arch/system#node=api")).toBe(true);
    expect(dispatchEvent).toHaveBeenCalledTimes(1);
    expect(dispatchEvent.mock.calls[0]![0].type).toBe("hashchange");
    expect(location.hash).toBe("#/view=docs&coll=arch&doc=system&sec=node%3Dapi");
    // Anywhere else, the hash changes and the browser sends the event itself.
    expect(followLink("doc://arch/system#node=web")).toBe(true);
    expect(dispatchEvent).toHaveBeenCalledTimes(1);
    expect(location.hash).toBe("/view=docs&coll=arch&doc=system&sec=node%3Dweb");
    vi.unstubAllGlobals();
  });

  it("has no screen for malformed forms", () => {
    for (const uri of ["doc://arch", "doc://arch/a/b", "doc://a/x", "doc://arch/Bad_Slug", "asset://doc_1", "asset://ast_1#x"]) expect(linkRoute(uri), uri).toBeNull();
  });

  it("writes Docs' parameters into the hash only while Docs is open", () => {
    expect(linkHref("doc://arch/overview#setup")).toBe("#/view=docs&coll=arch&doc=overview&sec=setup");
    expect(routeHash({ view: "all", mode: "board", filters: defaultFilters(), collection: "arch", doc: "x" })).toBe("#/view=all");
  });

  it("renders bare doc links, and asset images as placeholders without a source", () => {
    expect(links(render("see doc://arch/ and doc://arch/overview#setup."))).toEqual(["doc://arch/", "doc://arch/overview#setup"]);
    const html = render(`![Login page](asset://ast_1abc "after") and ![x](https://example.com/a.png)`);
    expect(html).toContain(`<img data-asset="ast_1abc" alt="Login page" title="after">`);
    expect(html).toContain(`src="https://example.com/a.png"`);
    expect(render(`![x"><script>](asset://ast_1)`)).not.toContain("<script>");
  });
});

// SCAFF-15: list and folder links open the board, by name or by id; link-targets.ts settles them on ids.
describe("list and folder links", () => {
  it("opens a list's board by KEY/name or by id", () => {
    location.hash = "#/view=all&task=WEB-1&tag=x&sv=vw_1";
    expect(linkRoute("list://web/Beta launch")).toMatchObject({ view: "space", space: "WEB", list: "Beta launch", task: undefined, saved: undefined, filters: defaultFilters() });
    expect(linkRoute("list://lst_1abc")).toMatchObject({ view: "space", space: undefined, list: "lst_1abc" });
    expect(linkHref("list://WEB/Beta launch")).toBe("#/view=space&space=WEB&list=Beta+launch");
    expect(linkHref("list://lst_1abc")).toBe("#/view=space&list=lst_1abc");
  });

  it("opens a space's board filtered to a folder by KEY/name or by id", () => {
    location.hash = "#/view=space&space=OPS&list=lst_x";
    expect(linkRoute("folder://web/Design system")).toMatchObject({ view: "space", space: "WEB", list: undefined, filters: { ...defaultFilters(), folder: "Design system" } });
    expect(linkRoute("folder://fol_1abc")).toMatchObject({ view: "space", space: undefined, list: undefined, filters: { folder: "fol_1abc" } });
    expect(linkHref("folder://WEB/Design")).toBe("#/view=space&space=WEB&folder=Design");
    expect(linkHref("folder://fol_1abc")).toBe("#/view=space&folder=fol_1abc");
  });

  it("has no screen for malformed forms or fragments", () => {
    for (const uri of ["list://WEB", "list://WEB/", "list://WEB/ ", "list://9X/a", "list://lst_1#x", "folder://Design", "folder://fol_1#a", "list://web-x/a"]) expect(linkRoute(uri), uri).toBeNull();
  });

  it("renders bare and markdown links to lists and folders", () => {
    expect(links(render("see list://lst_1abc and folder://WEB/Design."))).toEqual(["list://lst_1abc", "folder://WEB/Design"]);
    expect(render("[the beta](<list://WEB/Beta launch>)")).toContain(`href="#/view=space&amp;space=WEB&amp;list=Beta+launch" data-link="list://WEB/Beta launch"`);
  });

  it("takes only literal spaces in a target, no tabs, line breaks or control characters", () => {
    expect(linkRoute("list://WEB/Beta launch")).toMatchObject({ list: "Beta launch" });
    for (const uri of ["list://WEB/Beta\nlaunch", "list://WEB/Beta\r\nlaunch", "list://WEB/Beta\tlaunch", "folder://WEB/De\u0000sign", "folder://WEB/Design\u007f", "list://lst_1abc#\u0001"]) expect(linkRoute(uri), JSON.stringify(uri)).toBeNull();
  });

  it("leaves a bare named list or folder link as text when its name may go on past a space", () => {
    // PR #81 review item 2: bare, list://WEB/Beta launch would link list://WEB/Beta, the wrong list.
    expect(links(render("see list://WEB/Beta launch for the plan"))).toEqual([]);
    expect(links(render("folder://WEB/Design system"))).toEqual([]);
    expect(render("see list://WEB/Beta launch")).toContain("list://WEB/Beta launch");
    // Nothing follows, or punctuation does: the name can't go on, so it links.
    expect(links(render("see list://WEB/Beta, folder://WEB/Design. and list://WEB/General"))).toEqual(["list://WEB/Beta", "folder://WEB/Design", "list://WEB/General"]);
    // Ids and other schemes link as before, whatever follows; a markdown link takes the whole name.
    expect(links(render("list://lst_1abc and folder://fol_1abc then task://WEB-1 and doc://arch/overview here"))).toEqual(["list://lst_1abc", "folder://fol_1abc", "task://WEB-1", "doc://arch/overview"]);
    expect(links(render("[Beta launch](<list://WEB/Beta launch>) and more"))).toEqual(["list://WEB/Beta launch"]);
  });
});

describe("pull request links (GH-12)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("opens a readable github-pr:// link on GitHub, with no route in the app", () => {
    expect(linkHref("github-pr://acme/web/42")).toBe("https://github.com/acme/web/pull/42");
    expect(linkHref("github-pr://Acme-Co/web.site_2/7")).toBe("https://github.com/Acme-Co/web.site_2/pull/7");
    // Enterprise Managed Users' logins and orgs carry an underscore.
    expect(linkHref("github-pr://octocat_acme/web/42")).toBe("https://github.com/octocat_acme/web/pull/42");
    expect(linkRoute("github-pr://acme/web/42")).toBeNull();
  });

  it("has no href for the stable form, fragments or malformed targets", () => {
    for (const uri of ["github-pr://ghp_1abc", "github-pr://acme/web/42#x", "github-pr://acme/web", "github-pr://acme/web/0", "github-pr://acme/../1", "github-pr://-acme/web/1", "github-pr://acme/web/4x"]) expect(linkHref(uri), uri).toBeNull();
  });

  it("opens one in a new tab when followed", () => {
    const open = vi.fn();
    vi.stubGlobal("window", { open });
    expect(followLink("github-pr://acme/web/42")).toBe(true);
    expect(open).toHaveBeenCalledWith("https://github.com/acme/web/pull/42", "_blank", "noopener,noreferrer");
  });

  it("links one in markdown to GitHub, bare or written as a link", () => {
    expect(render("see github-pr://acme/web/42")).toContain(`href="https://github.com/acme/web/pull/42" data-link="github-pr://acme/web/42"`);
    expect(render("[the fix](github-pr://acme/web/42)")).toContain(`href="https://github.com/acme/web/pull/42"`);
  });
});
