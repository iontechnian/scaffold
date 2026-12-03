import type { CollectionDTO, CreateCollectionInput } from "@scaffold/docs-core";
import { enc, req } from "./client";

export const collectionApi = {
  collections: () => req<CollectionDTO[]>("GET", "/api/collections"),
  createCollection: (input: CreateCollectionInput) => req<CollectionDTO>("POST", "/api/collections", input),
  collection: (key: string) => req<CollectionDTO>("GET", `/api/collections/${enc(key)}`),
};
