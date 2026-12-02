/** One file's upload, as `request_upload` returns it. */
export interface UploadTicketDTO {
  /** The pending asset's link, `asset://ast_...`: usable in pages and evidence right away. */
  uri: string;
  filename: string;
  media_type: string;
  /** The one-time URL to PUT the bytes to. Its `t` parameter is the credential: no bearer token needed. */
  upload_url: string;
  /** A ready-to-run curl command for the file, assuming it is in the current directory. */
  command: string;
}

/** What `request_upload` returns: one ticket per file, in the order given. */
export interface RequestUploadsDTO {
  uploads: UploadTicketDTO[];
  /** When the URLs stop working (15 minutes from now); request new ones after that. */
  expires_at: string;
  /** The largest file the server takes, in bytes (`SCAFFOLD_MAX_UPLOAD_MB`). */
  max_bytes: number;
}
