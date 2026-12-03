import { useCallback, useState, useSyncExternalStore } from "react";
import type { AssetDTO } from "../api";
import { UploadTracker } from "../upload-tracker";

/**
 * Uploads with their progress, for any part of the app that takes files (the doc editor, a task's
 * attachments). Pass a tracker that should outlive the component (the doc editor passes its draft's,
 * so uploads finish into the kept draft after the editor is left); without one, the component gets
 * its own. `upload` sends one file and resolves with the ready asset; `uploads` lists the ones in
 * flight and the failed ones (until dismissed), for `UploadList`. A finished upload drops out.
 */
export function useUploads(given?: UploadTracker) {
  const [own] = useState(() => given ?? new UploadTracker());
  const tracker = given ?? own;
  const uploads = useSyncExternalStore(tracker.subscribe, () => tracker.uploads);
  const upload = useCallback((file: File, key?: string): Promise<AssetDTO> => tracker.upload(file, key), [tracker]);
  const dismiss = useCallback((key: string) => tracker.dismiss(key), [tracker]);
  return { uploads, busy: uploads.some((u) => u.state === "requesting" || u.state === "uploading"), upload, dismiss };
}
