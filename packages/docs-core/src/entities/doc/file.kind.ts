import { invalid } from "@scaffold/platform-core";
import type { DocKind } from "./doc-kind.js";

/**
 * A file placed in the tree: a doc around an asset (image, video, PDF, ...). Its bytes are the
 * asset's, so it has no content of its own; `create_doc` takes the asset's link, and `get_doc`
 * returns the asset's metadata and content URL (DocService adds them, since that needs a read).
 */
export const fileKind: DocKind = {
  name: "file",
  viewer: "file",
  description: "A file (image, video, PDF, ...) placed in the tree; its bytes are an asset.",
  appendable: false,
  creatable: true,
  wrapsAsset: true,
  content(content) {
    if (content !== undefined) throw invalid("A file doc has no content of its own; its bytes are its asset.", "Leave out `content` and `append` for a file doc.");
    return null;
  },
  read: () => ({}),
};
