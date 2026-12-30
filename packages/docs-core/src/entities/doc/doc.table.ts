export interface DocsTable {
  id: string;
  collection_id: string;
  /** The parent doc in the same collection, or null at the top level. */
  parent_id: string | null;
  /** Sparse sort order among siblings (steps of 1024, like task positions). */
  position: number;
  /** Lowercase words joined by hyphens, unique within the collection (archived docs included): `doc://<key>/<slug>`. */
  slug: string;
  /** A registered kind: `markdown`, `file`, or one another module adds (`diagram`). */
  kind: string;
  title: string;
  /** Markdown for pages, JSON for diagrams, null for files. */
  content: string | null;
  /** A file doc's asset (`ast_...`), null for other kinds. */
  asset_id: string | null;
  /** Bumped on every change; `expected_version` is checked against it. */
  version: number;
  created_by: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
  /**
   * The page that owns this doc (a diagram drawn for it, docs.md §10.4), or null. An owned doc's
   * `parent_id` is its page too; it is hidden from trees and listed on its page as `diagrams`.
   */
  owner_id: string | null;
}
