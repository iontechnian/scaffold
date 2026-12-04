import type { CreateDocInput, DocTreeDTO, UpdateDocInput } from "@scaffold/docs-core";
import { forgetEmbedDoc } from "../doc-embed-cache";
import { enc, req } from "./client";
import type { DocPage } from "./types";

export const docApi = {
  docTree: (collection: string) => req<DocTreeDTO>("GET", `/api/collections/${enc(collection)}/docs`),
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
};
