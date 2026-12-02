export interface UploadsTable {
  id: string;
  /** sha256 (hex) of the URL's one-time secret; the secret itself is returned once and never stored. */
  token_hash: string;
  /** The pending asset the upload fills. One upload per asset. */
  asset_id: string;
  /** `SCAFFOLD_MAX_UPLOAD_MB` in bytes when the upload was requested. */
  max_bytes: number;
  /** The media type the content must have (declared to request_upload, checked against the bytes). */
  media_type: string;
  expires_at: string;
  /** Set by the PUT that stored the content; a URL with it set is used up. */
  completed_at: string | null;
  /** Who requested the upload: the PUT is attributed to them. */
  created_by: string;
  /** The real connection when a persona requested it. */
  via: string | null;
  created_at: string;
}
