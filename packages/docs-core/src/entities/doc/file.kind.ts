import { invalid } from "@scaffold/platform-core";
import type { DocKind } from "./doc-kind.js";

/**
 * A file placed in the tree: a doc around an asset (image, video, PDF, ...). Its bytes are the
 * asset's, so it has no content of its own. Creating one needs assets (docs/suite/docs.md §4),
 * which don't exist yet, so the kind is registered but not creatable.
 */
export const fileKind: DocKind = {
  name: "file",
  viewer: "file",
  description: "A file (image, video, PDF, ...) placed in the tree; its bytes are an asset.",
  appendable: false,
  creatable: { hint: "File docs can't be created yet; create a markdown page instead, or link to the file from one." },
  content(content) {
    if (content !== undefined) throw invalid("A file doc has no content of its own; its bytes are its asset.", "Leave out `content` and `append` for a file doc.");
    return null;
  },
  read: (row) => ({ asset: row.asset_id ? `asset://${row.asset_id}` : null }),
};
