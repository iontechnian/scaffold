import { describe, expect, it } from "vitest";
import type { Overview, SpaceDTO } from "../src/api";
import { defaultFilters } from "../src/filters";
import { settledRoute, settleLinkTarget, spaceOfDescription } from "../src/link-targets";
import type { Route } from "../src/route";

// SCAFF-15: a list:// or folder:// link's route (links.ts) settled on the space key and ids.
const list = (id: string, name: string) => ({ id, name }) as never;
const web = {
  id: "spc_web",
  key: "WEB",
  name: "Website",
  statuses: [],
  lists: [list("lst_gen", "General")],
  folders: [{ id: "fol_rel", space: "WEB", name: "Releases", description: null, position: 0, lists: [list("lst_v1", "Beta launch")] }],
} as unknown as SpaceDTO;
const ops = { id: "spc_ops", key: "OPS", name: "Infra", statuses: [], lists: [list("lst_ops", "General")] } as unknown as SpaceDTO;
const overview = { spaces: [web, ops], actors: [] } as unknown as Overview;
const board = (r: Partial<Route>): Route => ({ view: "space", mode: "board", filters: defaultFilters(), ...r });
const inFolder = (folder: string) => ({ ...defaultFilters(), folder });

describe("settling list links", () => {
  it("replaces a list's name with its id, folders included, any case", () => {
    expect(settleLinkTarget(board({ space: "WEB", list: "beta LAUNCH" }), overview)).toEqual({ settle: { list: "lst_v1" } });
    expect(settleLinkTarget(board({ space: "WEB", list: "General" }), overview)).toEqual({ settle: { list: "lst_gen" } });
  });

  it("finds the space of a list opened by id", () => {
    expect(settleLinkTarget(board({ list: "lst_ops" }), overview)).toEqual({ settle: { space: "OPS" } });
    expect(settleLinkTarget(board({ list: "lst_v1" }), overview)).toEqual({ settle: { space: "WEB" } });
  });

  it("asks the server about an id the overview doesn't list (an archived list)", () => {
    expect(settleLinkTarget(board({ list: "lst_gone" }), overview)).toEqual({ describe: "list://lst_gone" });
  });

  it("leaves settled routes, unknown names and unknown spaces alone", () => {
    expect(settleLinkTarget(board({ space: "WEB", list: "lst_v1" }), overview)).toBeNull();
    expect(settleLinkTarget(board({ space: "WEB", list: "Nope" }), overview)).toBeNull();
    expect(settleLinkTarget(board({ space: "WEB", list: "lst_gone" }), overview)).toBeNull();
    expect(settleLinkTarget(board({ space: "GONE", list: "General" }), overview)).toBeNull();
    expect(settleLinkTarget(board({ list: "Nope" }), overview)).toBeNull();
    expect(settleLinkTarget(board({ space: "WEB" }), overview)).toBeNull();
    expect(settleLinkTarget({ ...board({ list: "lst_ops" }), view: "all" }, overview)).toBeNull();
    expect(settleLinkTarget(board({ list: "lst_ops" }), null)).toBeNull();
  });
});

describe("settling folder links", () => {
  it("replaces a folder's name with its id", () => {
    expect(settleLinkTarget(board({ space: "WEB", filters: inFolder("releases") }), overview)).toEqual({ settle: { folder: "fol_rel" } });
    expect(settleLinkTarget(board({ space: "WEB", filters: inFolder("fol_rel") }), overview)).toBeNull();
  });

  it("finds the space of a folder opened by id, and asks the server about one the overview doesn't list", () => {
    expect(settleLinkTarget(board({ filters: inFolder("fol_rel") }), overview)).toEqual({ settle: { space: "WEB", folder: "fol_rel" } });
    expect(settleLinkTarget(board({ filters: inFolder("fol_gone") }), overview)).toEqual({ describe: "folder://fol_gone" });
  });

  it("fills in the space of an older bookmark naming a folder without one", () => {
    // Settling applies to every space route, not only those a link opened (kept on purpose, PR #81 review item 5).
    expect(settleLinkTarget(board({ filters: inFolder("Releases") }), overview)).toEqual({ settle: { space: "WEB", folder: "fol_rel" } });
    expect(settleLinkTarget(board({ filters: inFolder("Nope") }), overview)).toBeNull();
  });

  it("leaves an unknown folder in a listed space alone (the board shows the whole space)", () => {
    expect(settleLinkTarget(board({ space: "OPS", filters: inFolder("Releases") }), overview)).toBeNull();
  });
});

describe("the space of a described list or folder", () => {
  it("is its parent's key, when the overview lists that space", () => {
    const d = (parent?: string) => ({ uri: "list://lst_gone", scheme: "list", checked: true, exists: true, kind: "list", title: "Old", stable: "list://lst_gone", readable: "list://OPS/Old", parent, archived: true });
    expect(spaceOfDescription(d("space://spc_ops"), overview)).toEqual({ space: "OPS" });
    expect(spaceOfDescription(d("space://spc_gone"), overview)).toBeNull();
    expect(spaceOfDescription(d(), overview)).toBeNull();
    expect(spaceOfDescription(undefined, overview)).toBeNull();
  });
});

describe("the patch that settles a route", () => {
  it("replaces only the folder of the filters as they are now", () => {
    const now = board({ filters: { ...defaultFilters(), text: "typed meanwhile", folder: "Releases" } });
    expect(settledRoute(now, { space: "WEB", folder: "fol_rel" })).toEqual({ space: "WEB", filters: { ...defaultFilters(), text: "typed meanwhile", folder: "fol_rel" } });
  });

  it("leaves the filters out when there's no folder to settle", () => {
    expect(settledRoute(board({}), { list: "lst_v1" })).toEqual({ list: "lst_v1" });
    expect(settledRoute(board({}), { space: "OPS" })).toEqual({ space: "OPS" });
  });
});
