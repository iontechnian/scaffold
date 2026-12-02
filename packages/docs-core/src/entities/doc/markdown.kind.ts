import { invalid } from "@scaffold/platform-core";
import type { DocKind } from "./doc-kind.js";

/** The largest markdown page stored, in characters. Long pages are read by section (DOCS-5), but there is still a ceiling. */
export const MAX_MARKDOWN = 1_000_000;

/** A markdown page: the default kind. */
export const markdownKind: DocKind = {
  name: "markdown",
  viewer: "markdown",
  description: "A markdown page.",
  appendable: true,
  creatable: true,
  content(content) {
    const text = content ?? "";
    if (text.length > MAX_MARKDOWN) {
      throw invalid(`The page is ${text.length} characters; the most a page holds is ${MAX_MARKDOWN}.`, "Split the content into several pages, nested under one parent.");
    }
    return text;
  },
  read: (row) => ({ content: row.content ?? "" }),
};
