import type { AssetStatus } from "./asset-status.js";

export interface AssetsTable {
  id: string;
  /** The content's sha256 (64 lowercase hex), the blob store's key; null while `pending`. */
  sha256: string | null;
  /** null while `pending`. An integer column, so at most 2 GiB (int4 on Postgres); uploads are capped far below. */
  size_bytes: number | null;
  /** One of the allowed media types (`media-type.ts`), checked against the content's first bytes. */
  media_type: string;
  /** The file's name as given, without any directory. */
  filename: string;
  title: string | null;
  /** Images, read from their headers when the format is known. */
  width: number | null;
  height: number | null;
  /** Video, when cheap to read; not read yet (decisions.md D36). */
  duration_ms: number | null;
  status: AssetStatus;
  created_by: string;
  created_at: string;
}
