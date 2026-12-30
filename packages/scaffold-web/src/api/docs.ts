import type { CreateDocInput, DeleteDocResultDTO, DocTreeDTO, UpdateDocInput } from "@scaffold/docs-core";
import { forgetEmbedDoc } from "../doc-embed-cache";
import { enc, req } from "./client";
import type { DocPage } from "./types";

export const docApi = {
  /** A collection's page tree; `includeArchived` adds archived docs and their subtrees (marked `archived`). */
  docTree: (collection: string, includeArchived = false) =>
    req<DocTreeDTO>("GET", `/api/collections/${enc(collection)}/docs${includeArchived ? "?include_archived=true" : ""}`),
  /**
   * One doc by its slug (or id) in a collection, or by id alone, with the whole content: the web view
   * renders all of it and scrolls to a section. File docs come with their asset and a signed content URL.
   */
  doc: (doc: string, collection?: string) =>
    req<DocPage>("GET", collection ? `/api/collections/${enc(collection)}/docs/${enc(doc)}?full=true` : `/api/docs/${enc(doc)}?full=true`),
  createDoc: (collection: string, input: Omit<CreateDocInput, "collection">) => req<DocPage>("POST", `/api/collections/${enc(collection)}/docs`, input),
  /** By id; moves (`parent`, `position`) and edits alike. Pages embedding the doc read it again (doc-embed-cache.ts). */
  updateDoc: (id: string, patch: Omit<UpdateDocInput, "doc">) =>
    req<DocPage>("PATCH", `/api/docs/${enc(id)}`, patch).finally(() => forgetEmbedDoc(id)),
  /**
   * Deletes an archived doc and its subtree for good, by id (admin only; a member gets FORBIDDEN).
   * Pages embedding any of them read them again, as missing.
   */
  deleteDoc: (id: string, expectedVersion?: number) =>
    req<DeleteDocResultDTO>("DELETE", `/api/docs/${enc(id)}${expectedVersion === undefined ? "" : `?expected_version=${expectedVersion}`}`).then((result) => {
      for (const d of [result.deleted, ...result.descendants]) forgetEmbedDoc(d.id);
      return result;
    }),
};
