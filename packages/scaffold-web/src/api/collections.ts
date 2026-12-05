import type { CollectionDTO, CreateCollectionInput, UpdateCollectionInput } from "@scaffold/docs-core";
import { enc, req } from "./client";

/** What a collection update changes (the collection itself is in the path). */
export type CollectionChanges = Omit<UpdateCollectionInput, "collection">;

export const collectionApi = {
  /** Every collection; with `includeArchived`, archived ones too (each with `archived: true`). */
  collections: (includeArchived = false) => req<CollectionDTO[]>("GET", `/api/collections${includeArchived ? "?include_archived=true" : ""}`),
  createCollection: (input: CreateCollectionInput) => req<CollectionDTO>("POST", "/api/collections", input),
  collection: (key: string) => req<CollectionDTO>("GET", `/api/collections/${enc(key)}`),
  /** Rename, move (space and folder, decisions.md D59) or archive a collection. */
  updateCollection: (key: string, changes: CollectionChanges) => req<CollectionDTO>("PATCH", `/api/collections/${enc(key)}`, changes),
};
