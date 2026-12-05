import { describe, expect, it } from "vitest";
import type { CollectionDTO, SpaceDTO } from "../src/api";
import { collectionFolder, collectionSpaceKey, groupCollections, spaceTree, type TreeLeaf } from "../src/space-tree";

const list = (id: string, name: string) => ({ id, name }) as never;
const coll = (key: string, name: string, space: string | null = null, folder: string | null = null) => ({ id: `col_${key}`, key, name, space, folder }) as CollectionDTO;
const web = {
  id: "spc_web",
  key: "WEB",
  name: "Website",
  lists: [list("lst_b", "Backlog"), list("lst_a", "Alpha")],
  folders: [
    { id: "fol_rel", space: "WEB", name: "Releases", description: null, position: 0, lists: [list("lst_v1", "v1.0")] },
    { id: "fol_x", space: "WEB", name: "Notes #2", description: null, position: 1, lists: [] },
  ],
} as unknown as SpaceDTO;
const ops = { id: "spc_ops", key: "OPS", name: "Infra", lists: [list("lst_ops", "General")] } as unknown as SpaceDTO;
const names = (leaves: TreeLeaf[]) => leaves.map((l) => (l.kind === "list" ? `list:${l.list.name}` : `coll:${l.collection.name}`));

describe("space tree", () => {
  it("reads a collection's space key from its link", () => {
    expect(collectionSpaceKey(coll("a", "A", "space://web"))).toBe("WEB");
    expect(collectionSpaceKey(coll("a", "A"))).toBeNull();
    expect(collectionSpaceKey(coll("a", "A", "https://x"))).toBeNull();
  });

  it("finds a collection's folder by readable link (any case) or stable id, only in that space", () => {
    const folders = web.folders!;
    expect(collectionFolder(coll("a", "A", "space://WEB", "folder://WEB/Releases"), folders)?.id).toBe("fol_rel");
    expect(collectionFolder(coll("a", "A", "space://WEB", "folder://web/releases"), folders)?.id).toBe("fol_rel");
    expect(collectionFolder(coll("a", "A", "space://WEB", "folder://fol_x"), folders)?.id).toBe("fol_x");
    expect(collectionFolder(coll("a", "A", "space://WEB", "folder://OPS/Releases"), folders)).toBeUndefined();
    expect(collectionFolder(coll("a", "A", "space://WEB", "folder://fol_gone"), folders)).toBeUndefined();
    expect(collectionFolder(coll("a", "A", "space://WEB", null), folders)).toBeUndefined();
  });

  it("puts folders first, then lists in their order, then collections by name, in the space and in each folder", () => {
    const tree = spaceTree(web, [
      coll("zeta", "zeta notes", "space://WEB"),
      coll("arch", "Architecture", "space://WEB"),
      coll("rn", "Release notes", "space://WEB", "folder://WEB/Releases"),
      coll("gone", "Old folder", "space://WEB", "folder://WEB/Archived folder"),
    ]);
    expect(tree.folders.map((f) => f.folder.name)).toEqual(["Releases", "Notes #2"]);
    expect(names(tree.folders[0]!.leaves)).toEqual(["list:v1.0", "coll:Release notes"]);
    expect(tree.folders[1]!.leaves).toEqual([]);
    // A collection whose folder isn't open sits at the space's root.
    expect(names(tree.leaves)).toEqual(["list:Backlog", "list:Alpha", "coll:Architecture", "coll:Old folder", "coll:zeta notes"]);
  });

  it("works for a space without folders", () => {
    const tree = spaceTree(ops, [coll("run", "Runbooks", "space://OPS")]);
    expect(tree.folders).toEqual([]);
    expect(names(tree.leaves)).toEqual(["list:General", "coll:Runbooks"]);
  });

  it("groups collections by space, and those without a listed space under No space", () => {
    const { bySpace, noSpace } = groupCollections(
      [web, ops],
      [coll("a", "A", "space://WEB"), coll("b", "B", "space://ops"), coll("z", "Zed"), coll("old", "Archived space", "space://OLD"), coll("c", "C", "space://WEB")],
    );
    expect(bySpace.get("WEB")?.map((c) => c.key)).toEqual(["a", "c"]);
    expect(bySpace.get("OPS")?.map((c) => c.key)).toEqual(["b"]);
    expect(noSpace.map((c) => c.key)).toEqual(["old", "z"]);
  });
});
