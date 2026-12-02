import type { AssetStatus } from "./asset-status.js";

/** An asset as `create_asset`, `get_doc` (file docs) and `GET /api/assets/:id` return it. */
export interface AssetDTO {
  id: string;
  /** `asset://ast_...`: the link to store and show (markdown embeds it as `![alt](asset://...)`). */
  uri: string;
  media_type: string;
  /** null until `ready`. */
  size_bytes: number | null;
  /** The content's sha256, also its ETag; null until `ready`. */
  sha256: string | null;
  filename: string;
  title: string | null;
  width: number | null;
  height: number | null;
  duration_ms: number | null;
  /** `ready` once its bytes are stored; `pending` while an upload is outstanding; `failed` when its upload expired unused. */
  status: AssetStatus;
  /** Where the server serves the bytes, relative to its base URL (`/api/assets/ast_.../content`). */
  content_url: string;
  created_by: string;
  created_at: string;
}
