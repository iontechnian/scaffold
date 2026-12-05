import type { CollectionDTO } from "../../api";

/** The archived collections in a listing made with `include_archived`, by name (SCAFF-12). */
export function archivedCollections(all: CollectionDTO[]): CollectionDTO[] {
  return all.filter((c) => c.archived).sort((a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
}

/**
 * Where a collection comes back when restored, for its row: "WEB / Releases", "WEB", or "No space".
 * A folder that is archived reads as null on the collection (decisions.md D59), so it comes back at the space's root.
 */
export function collectionPlace(c: CollectionDTO): string {
  const space = c.space?.replace(/^space:\/\//, "");
  if (!space) return "No space";
  const folder = c.folder?.replace(/^folder:\/\/[^/]+\//, "");
  return folder ? `${space} / ${decodeURIComponent(folder)}` : space;
}
