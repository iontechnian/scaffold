// SCAFF-6: Docs routes carry no space or list, so the sidebar never keeps a stale space expanded while a collection is open.
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultFilters } from "../src/filters";
import { readRoute, routeHash, type Route } from "../src/route";

const route = (r: Partial<Route>): Route => ({ view: "all", mode: "board", filters: defaultFilters(), ...r });
const at = (hash: string) => vi.stubGlobal("location", { hash });

afterEach(() => vi.unstubAllGlobals());

describe("a docs route", () => {
  it("leaves the previous screen's space and list out of its URL", () => {
    const hash = routeHash(route({ view: "docs", space: "WEB", list: "lst_1", collection: "arch", doc: "intro" }));
    expect(hash).toBe("#/view=docs&coll=arch&doc=intro");
  });

  it("reads an old view=docs URL with a space as one without", () => {
    at("#/view=docs&space=WEB&list=lst_1&coll=arch");
    const r = readRoute();
    expect(r).toMatchObject({ view: "docs", collection: "arch" });
    expect(r.space).toBeUndefined();
    expect(r.list).toBeUndefined();
  });

  it("does not change the space and list of other views", () => {
    expect(routeHash(route({ view: "space", space: "WEB", list: "lst_1" }))).toBe("#/view=space&space=WEB&list=lst_1");
    at("#/view=settings&space=WEB");
    expect(readRoute()).toMatchObject({ view: "settings", space: "WEB" });
    at("#/space=WEB&list=lst_1");
    expect(readRoute()).toMatchObject({ view: "space", space: "WEB", list: "lst_1" });
  });
});
