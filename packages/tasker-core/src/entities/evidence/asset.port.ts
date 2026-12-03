import type { Db as PlatformDb } from "@scaffold/platform-core";

/** What Evidence learns about one asset: enough to check a reference and show it. */
export interface EvidenceAssetInfo {
  /** `asset://ast_...` */
  uri: string;
  media_type: string;
  /** null until the asset is `ready`. */
  size_bytes: number | null;
  filename: string;
  title: string | null;
  width: number | null;
  height: number | null;
  /** `pending` while its upload is outstanding, `ready` once stored, `failed` when the upload expired unused. */
  status: string;
  /** Where the server serves the bytes (the web app's responses sign it, decisions.md D41). */
  content_url: string;
}

/**
 * The only thing Evidence needs from Docs (docs/suite/evidence.md §1, decisions.md D12): checking
 * `asset://` links and reading their metadata. Declared here, by the module that needs it (D5);
 * docs-core's `DocsAssetPort` matches it structurally and the server's composition passes it in
 * through `TaskerNeeds.assets` (D38). Without it (Tasker loaded bare), sections that reference
 * assets are refused.
 *
 * `describe` takes the caller's executor (a transaction works) and returns an entry per link: its
 * info, or null when no such asset exists. A malformed link is a VALIDATION error.
 */
export interface AssetPort {
  describe(db: PlatformDb<any>, uris: readonly string[]): Promise<Map<string, EvidenceAssetInfo | null>>;
}
