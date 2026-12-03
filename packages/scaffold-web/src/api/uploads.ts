import type { AssetDTO, RequestUploadInput, RequestUploadsDTO } from "@scaffold/docs-core";
import { ApiError, req } from "./client";

/**
 * Uploads from the web app, through the same flow agents use (docs/suite/docs.md §4): ask for
 * one-time upload URLs, then PUT each file's bytes to its URL. `upload-files.ts` puts the two together.
 */
export const uploadApi = {
  /** One-time upload URLs (valid 15 minutes) and a pending `asset://` per file, at most 20 files. */
  requestUploads: (input: RequestUploadInput) => req<RequestUploadsDTO>("POST", "/api/uploads", input),
};

/**
 * PUTs a file to its one-time upload URL and resolves with the ready asset (its `content_url` signed,
 * decisions.md D41). No bearer token: the URL's secret is the credential. The URL is sent to this
 * page's own origin (only its path and query are kept), since the host in it is the server's public
 * URL, which the browser may reach under another name. XMLHttpRequest rather than fetch, because only
 * it reports upload progress.
 */
export function putUpload(uploadUrl: string, file: Blob, mediaType: string, onProgress?: (loaded: number, total: number) => void): Promise<AssetDTO> {
  const url = new URL(uploadUrl, location.href);
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url.pathname + url.search);
    xhr.setRequestHeader("content-type", mediaType);
    xhr.upload.onprogress = (e) => onProgress?.(e.loaded, e.lengthComputable ? e.total : file.size);
    xhr.onload = () => {
      let data: { message?: string; hint?: string; details?: unknown; error?: string } | null = null;
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        /* not JSON */
      }
      if (xhr.status >= 200 && xhr.status < 300 && data) resolve(data as unknown as AssetDTO);
      else reject(new ApiError(data?.message ?? `The upload failed (HTTP ${xhr.status}).`, data?.hint, data?.details, data?.error));
    };
    xhr.onerror = () => reject(new ApiError("The upload was cut off.", "Check the connection and try again."));
    xhr.onabort = () => reject(new ApiError("The upload was stopped.", "Add the file again."));
    xhr.ontimeout = () => reject(new ApiError("The upload timed out.", "Check the connection and add the file again."));
    xhr.send(file);
  });
}
