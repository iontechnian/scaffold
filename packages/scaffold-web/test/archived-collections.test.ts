import { describe, expect, it } from "vitest";
import type { CollectionDTO } from "../src/api";
import { archivedCollections, collectionPlace } from "../src/components/docs/archived-collections";

const col = (key: string, name: string, extra: Partial<CollectionDTO> = {}): CollectionDTO => ({
  id: `col_${key}`,
  key,
  name,
  description: null,
  uri: `doc://${key}/`,
  space: null,
  folder: null,
  created_by: "ann",
  created_at: "2026-12-01T00:00:00.000Z",
  updated_at: "2026-12-01T00:00:00.000Z",
  ...extra,
});

describe("archived collections in All docs", () => {
  it("keeps only the archived ones, by name", () => {
    const all = [col("ops", "Runbooks", { archived: true }), col("arch", "Architecture"), col("old", "Old notes", { archived: true })];
    expect(archivedCollections(all).map((c) => c.key)).toEqual(["old", "ops"]);
    expect(archivedCollections([col("arch", "Architecture")])).toEqual([]);
  });

  it("says where a restored collection comes back", () => {
    expect(collectionPlace(col("a", "A"))).toBe("No space");
    expect(collectionPlace(col("a", "A", { space: "space://WEB" }))).toBe("WEB");
    expect(collectionPlace(col("a", "A", { space: "space://WEB", folder: "folder://WEB/Releases" }))).toBe("WEB / Releases");
  });

  it("shows a folder name as it is, without decoding it", () => {
    const at = (folder: string) => collectionPlace(col("a", "A", { space: "space://WEB", folder }));
    expect(at("folder://WEB/50% done")).toBe("WEB / 50% done");
    expect(at("folder://WEB/a%20b")).toBe("WEB / a%20b");
    expect(at("folder://WEB/Q1/Q2")).toBe("WEB / Q1/Q2");
  });

  it("says \"a folder\" when the folder's name can't be read", () => {
    expect(collectionPlace(col("a", "A", { space: "space://WEB", folder: "folder://fol_abc" }))).toBe("WEB / a folder");
  });
});
