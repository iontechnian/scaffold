import type { DocSearchResult } from "@scaffold/docs-core";
import { enc, req } from "./client";

export const docSearchApi = {
  /** search_docs: every word must be in a doc's title or content; titles holding them all come first. */
  searchDocs: (query: string, limit = 10) => req<DocSearchResult>("GET", `/api/docs/search?q=${enc(query)}&limit=${limit}`),
};
