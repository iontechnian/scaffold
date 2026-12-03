import type { AssetDTO } from "./api";
import { uploadFile, uploadKey, type UploadProgress } from "./upload-files";

/**
 * A set of uploads with their progress, outside React, so it can outlive the component that started
 * them: the doc editor keeps one per draft (drafts.ts), so an upload that finishes after the editor
 * was left still rewrites the kept draft. A task's attachments (DOCS-10) can keep one per task the
 * same way. `useUploads` shows one in a component; `UploadList` draws its `uploads`.
 */
export class UploadTracker {
  private list: UploadProgress[] = [];
  private listeners = new Set<() => void>();

  /** `send` is `uploadFile` (POST /api/uploads, then the PUT); tests pass their own. */
  constructor(private readonly send: typeof uploadFile = uploadFile) {}

  /** In flight and failed (until dismissed); a finished upload drops out. A new array on every change. */
  get uploads(): UploadProgress[] {
    return this.list;
  }

  /** Whether any upload is still running. */
  get busy(): boolean {
    return this.list.some((u) => u.state === "requesting" || u.state === "uploading");
  }

  /** Sends one file; resolves with the ready asset, rejects with the error the list also shows. */
  upload(file: File, key: string = uploadKey()): Promise<AssetDTO> {
    return this.send(file, key, (p) => this.set(p.state === "done" ? this.list.filter((u) => u.key !== p.key) : this.list.some((u) => u.key === p.key) ? this.list.map((u) => (u.key === p.key ? p : u)) : [...this.list, p]));
  }

  /**
   * Records a step after the upload failing (attaching the file to a task, say) as a failed entry,
   * listed with the uploads until dismissed; the upload itself had already dropped out when it finished.
   */
  fail(key: string, name: string, error: string): void {
    const entry: UploadProgress = { key, name, loaded: 0, total: 0, state: "failed", error };
    this.set(this.list.some((u) => u.key === key) ? this.list.map((u) => (u.key === key ? entry : u)) : [...this.list, entry]);
  }

  dismiss(key: string): void {
    this.set(this.list.filter((u) => u.key !== key));
  }

  /** For useSyncExternalStore: calls `listener` on every change, returns the unsubscribe. */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  private set(list: UploadProgress[]) {
    this.list = list;
    for (const l of this.listeners) l();
  }
}
