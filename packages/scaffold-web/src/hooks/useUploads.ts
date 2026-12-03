import { useCallback, useState } from "react";
import type { AssetDTO } from "../api";
import { uploadFile, uploadKey, type UploadProgress } from "../upload-files";

/**
 * Uploads with their progress, for any part of the app that takes files (the doc editor, a task's
 * attachments). `upload` sends one file and resolves with the ready asset; `uploads` lists the ones
 * in flight and the failed ones (until dismissed), for a progress list. A finished upload drops out.
 */
export function useUploads() {
  const [uploads, setUploads] = useState<UploadProgress[]>([]);

  const upload = useCallback((file: File, key = uploadKey()): Promise<AssetDTO> => {
    const track = (p: UploadProgress) =>
      setUploads((list) => (p.state === "done" ? list.filter((u) => u.key !== p.key) : list.some((u) => u.key === p.key) ? list.map((u) => (u.key === p.key ? p : u)) : [...list, p]));
    return uploadFile(file, key, track);
  }, []);

  const dismiss = useCallback((key: string) => setUploads((list) => list.filter((u) => u.key !== key)), []);

  return { uploads, busy: uploads.some((u) => u.state === "requesting" || u.state === "uploading"), upload, dismiss };
}
