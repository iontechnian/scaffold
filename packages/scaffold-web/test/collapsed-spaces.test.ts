// SCAFF-1: which sidebar spaces are collapsed, kept per browser, and which space a route expands.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CollectionDTO, ViewDTO } from "../src/api";
import { allCollapsed, pruneSpaces, readCollapsedSpaces, toggleAllSpaces, toggleSpace, writeCollapsedSpaces } from "../src/components/sidebar/collapsed-spaces";
import { routeSpace } from "../src/components/sidebar/route-space";
import { defaultFilters } from "../src/filters";
import type { Route } from "../src/route";

let store: Map<string, string>;
beforeEach(() => {
  store = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("collapsed spaces", () => {
  it("round-trips the ids under its own key", () => {
    expect(readCollapsedSpaces()).toEqual(new Set());
    writeCollapsedSpaces(new Set(["spc_a", "spc_b"]));
    expect(JSON.parse(store.get("scaffold.sidebar.collapsedSpaces")!)).toEqual(["spc_a", "spc_b"]);
    expect(readCollapsedSpaces()).toEqual(new Set(["spc_a", "spc_b"]));
  });

  it("ignores storage failures and bad stored values", () => {
    store.set("scaffold.sidebar.collapsedSpaces", "{not json");
    expect(readCollapsedSpaces()).toEqual(new Set());
    store.set("scaffold.sidebar.collapsedSpaces", JSON.stringify({ a: 1 }));
    expect(readCollapsedSpaces()).toEqual(new Set());
    store.set("scaffold.sidebar.collapsedSpaces", JSON.stringify(["spc_a", 3]));
    expect(readCollapsedSpaces()).toEqual(new Set(["spc_a"]));
    const fail = () => {
      throw new Error("denied");
    };
    vi.stubGlobal("localStorage", { getItem: fail, setItem: fail });
    expect(readCollapsedSpaces()).toEqual(new Set());
    expect(() => writeCollapsedSpaces(new Set(["spc_a"]))).not.toThrow();
  });

  it("toggles one space without changing the set it was given", () => {
    const before = new Set(["spc_a"]);
    expect(toggleSpace(before, "spc_b")).toEqual(new Set(["spc_a", "spc_b"]));
    expect(toggleSpace(before, "spc_a")).toEqual(new Set());
    expect(before).toEqual(new Set(["spc_a"]));
  });

  it("collapses every space, or expands them all once every one is collapsed", () => {
    const ids = ["spc_a", "spc_b"];
    expect(allCollapsed(new Set(), ids)).toBe(false);
    expect(allCollapsed(new Set(["spc_a"]), ids)).toBe(false);
    expect(allCollapsed(new Set(["spc_a", "spc_b"]), ids)).toBe(true);
    expect(allCollapsed(new Set(), [])).toBe(false);
    expect(toggleAllSpaces(new Set(["spc_a"]), ids)).toEqual(new Set(ids));
    // An id of a space no longer listed (deleted, archived) is left alone.
    expect(toggleAllSpaces(new Set(["spc_a", "spc_b", "spc_gone"]), ids)).toEqual(new Set(["spc_gone"]));
  });

  it("prunes the ids of spaces no longer listed", () => {
    expect(pruneSpaces(new Set(["spc_a", "spc_gone"]), ["spc_a", "spc_b"])).toEqual(new Set(["spc_a"]));
    expect(pruneSpaces(new Set(["spc_a"]), [])).toEqual(new Set());
  });
});

describe("the space a route expands", () => {
  const route = (r: Partial<Route>): Route => ({ view: "all", mode: "board", filters: defaultFilters(), ...r });
  const views = [{ id: "view_web", name: "Mine", space: "WEB" }, { id: "view_all", name: "All", space: null }] as unknown as ViewDTO[];

  it("is the space of an open list", () => {
    expect(routeSpace(route({ view: "space", space: "WEB", list: "lst_1" }), views)).toBe("WEB");
  });

  it("is not the space whose board is open, since the board is the space's own row", () => {
    expect(routeSpace(route({ view: "space", space: "WEB" }), views)).toBeUndefined();
    expect(routeSpace(route({ view: "settings", space: "WEB" }), views)).toBeUndefined();
  });

  it("is the space of an open task, by its ref, wherever it was opened", () => {
    expect(routeSpace(route({ view: "all", task: "OPS-12" }), views)).toBe("OPS");
    expect(routeSpace(route({ view: "space", space: "WEB", task: "ops-3" }), views)).toBe("OPS");
    expect(routeSpace(route({ view: "all", task: "tsk_123" }), views)).toBeUndefined();
  });

  it("is the space of an open saved view, and none for an instance-wide one", () => {
    expect(routeSpace(route({ view: "space", space: "WEB", saved: "view_web" }), views)).toBe("WEB");
    expect(routeSpace(route({ view: "all", saved: "view_all" }), views)).toBeUndefined();
    expect(routeSpace(route({ view: "all", saved: "view_unknown" }), views)).toBeUndefined();
    // An instance-wide view filtering one list still expands no space.
    expect(routeSpace(route({ view: "space", space: "WEB", list: "lst_1", saved: "view_all" }), views)).toBeUndefined();
  });

  it("is the space of an open collection, and none for a collection without one (SCAFF-6)", () => {
    const collections = [
      { key: "arch", space: "space://WEB" },
      { key: "loose", space: null },
    ] as unknown as CollectionDTO[];
    expect(routeSpace(route({ view: "docs", collection: "Arch", doc: "intro" }), views, collections)).toBe("WEB");
    expect(routeSpace(route({ view: "docs", collection: "loose" }), views, collections)).toBeUndefined();
    expect(routeSpace(route({ view: "docs", collection: "unknown" }), views, collections)).toBeUndefined();
    expect(routeSpace(route({ view: "docs" }), views, collections)).toBeUndefined();
  });
});
