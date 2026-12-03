import { api, putUpload, type AssetDTO } from "./api";

/** One file's upload as the UI shows it. */
export interface UploadProgress {
  key: string;
  name: string;
  /** Bytes sent so far, and the file's size. */
  loaded: number;
  total: number;
  state: "requesting" | "uploading" | "done" | "failed";
  /** Why it failed, with the server's hint. */
  error?: string;
}

let next = 0;
/** A key unique within this page, for an upload and the placeholder that stands for it. */
export const uploadKey = () => `u${++next}`;

/**
 * Uploads one file the way agents do (docs/suite/docs.md §4): `POST /api/uploads` for a one-time URL,
 * then the PUT. Resolves with the ready asset, whose signed `content_url` can be shown at once;
 * rejects with an `ApiError` (a refused type or size, an expired URL, a cut connection). The media
 * type is the browser's when it knows one, else the server takes it from the filename.
 */
export async function uploadFile(file: File, key: string, onProgress: (p: UploadProgress) => void): Promise<AssetDTO> {
  const p: UploadProgress = { key, name: file.name, loaded: 0, total: file.size, state: "requesting" };
  const report = (patch: Partial<UploadProgress>) => {
    Object.assign(p, patch);
    onProgress({ ...p });
  };
  report({});
  try {
    const { uploads } = await api.requestUploads({ files: [{ filename: file.name, media_type: file.type || undefined, size_bytes: file.size || undefined }] });
    const ticket = uploads[0]!;
    report({ state: "uploading" });
    const asset = await putUpload(ticket.upload_url, file, ticket.media_type, (loaded, total) => report({ loaded, total }));
    report({ state: "done", loaded: p.total });
    return asset;
  } catch (e) {
    const err = e as { message?: string; hint?: string };
    report({ state: "failed", error: err.hint ? `${err.message} ${err.hint}` : String(err.message ?? e) });
    throw e;
  }
}

/**
 * A pasted screenshot arrives as "image.png"; it gets a name that says when it was pasted, so a
 * collection's files stay told apart. Other files keep their own name.
 */
export function namePasted(file: File, now = new Date()): File {
  const m = /^image\.(\w+)$/i.exec(file.name);
  if (!m) return file;
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return new File([file], `pasted-${stamp}.${m[1]!.toLowerCase()}`, { type: file.type, lastModified: file.lastModified });
}
