import { describe, expect, it } from "vitest";
import type { CollectionDTO, SpaceDTO } from "../src/api";
import { folderMoves, initialChoice, offeredChoice, spaceTargets, toFolder, toSpace } from "../src/collection-moves";

const coll = (space: string | null, folder: string | null = null) => ({ id: "col_a", key: "arch", name: "Architecture", space, folder }) as CollectionDTO;
const rel = { id: "fol_rel", space: "WEB", name: "Releases", description: null, position: 0, lists: [] };
const notes = { id: "fol_notes", space: "WEB", name: "Notes #2", description: null, position: 1, lists: [] };
const web = { id: "spc_web", key: "WEB", name: "Website", lists: [], folders: [rel, notes] } as unknown as SpaceDTO;
const ops = { id: "spc_ops", key: "OPS", name: "Infra", lists: [] } as unknown as SpaceDTO;

describe("collection moves (SCAFF-7)", () => {
  it("offers every folder of the space for a collection at the space's root, and no way out", () => {
    const m = folderMoves(coll("space://WEB"), web.folders!);
    expect(m.current).toBeUndefined();
    expect(m.into.map((f) => f.id)).toEqual(["fol_rel", "fol_notes"]);
  });

  it("offers the other folders and a way out for a collection in a folder", () => {
    const m = folderMoves(coll("space://WEB", "folder://web/releases"), web.folders!);
    expect(m.current?.id).toBe("fol_rel");
    expect(m.into.map((f) => f.id)).toEqual(["fol_notes"]);
  });

  it("offers no folder moves in No space", () => {
    expect(folderMoves(coll(null), [])).toEqual({ current: undefined, into: [] });
  });

  it("moves into a folder by id (a name with # can't go in a link) and out with null", () => {
    expect(toFolder(notes)).toEqual({ folder: "fol_notes" });
    expect(toFolder(null)).toEqual({ folder: null });
  });

  it("moves to a space alone (the server clears the old folder), into a folder there, or out of every space", () => {
    expect(toSpace("OPS")).toEqual({ space: "OPS" });
    expect(toSpace("WEB", "fol_rel")).toEqual({ space: "WEB", folder: "fol_rel" });
    expect(toSpace(null)).toEqual({ space: null });
  });

  it("offers every listed space but the collection's own, any case", () => {
    expect(spaceTargets(coll("space://web"), [web, ops]).map((s) => s.key)).toEqual(["OPS"]);
    expect(spaceTargets(coll(null), [web, ops]).map((s) => s.key)).toEqual(["WEB", "OPS"]);
    expect(spaceTargets(coll("space://GONE"), [web, ops]).map((s) => s.key)).toEqual(["WEB", "OPS"]);
  });
});

describe("the Move dialog's choice (SCAFF-13)", () => {
  const targets = [web, ops];
  it("starts on the first offered space, at its root", () => {
    expect(initialChoice(targets)).toEqual({ spaceKey: "WEB", folderId: "" });
    expect(initialChoice([])).toEqual({ spaceKey: "", folderId: "" });
    expect(offeredChoice(targets, "", "")).toEqual({ spaceKey: "WEB", folderId: "" });
  });

  it("keeps the starting space when a refresh adds or reorders spaces", () => {
    const start = initialChoice(targets);
    const added = { id: "spc_ads", key: "ADS", name: "Ads", lists: [] } as unknown as SpaceDTO;
    expect(offeredChoice([added, ops, web], start.spaceKey, start.folderId)).toEqual({ spaceKey: "WEB", folderId: "" });
    expect(offeredChoice([ops, web], start.spaceKey, start.folderId)).toEqual({ spaceKey: "WEB", folderId: "" });
  });

  it("keeps an offered space and one of its folders", () => {
    expect(offeredChoice(targets, "WEB", "fol_notes")).toEqual({ spaceKey: "WEB", folderId: "fol_notes" });
    expect(offeredChoice(targets, "OPS", "")).toEqual({ spaceKey: "OPS", folderId: "" });
  });

  it("falls back to the first space when the chosen one is no longer offered, dropping its folder", () => {
    expect(offeredChoice([ops], "WEB", "fol_rel")).toEqual({ spaceKey: "OPS", folderId: "" });
  });

  it("drops a folder that is gone or belongs to another space", () => {
    expect(offeredChoice(targets, "WEB", "fol_gone")).toEqual({ spaceKey: "WEB", folderId: "" });
    expect(offeredChoice(targets, "OPS", "fol_rel")).toEqual({ spaceKey: "OPS", folderId: "" });
  });

  it("offers nothing when there is no target", () => {
    expect(offeredChoice([], "WEB", "fol_rel")).toEqual({ spaceKey: "", folderId: "" });
  });
});
