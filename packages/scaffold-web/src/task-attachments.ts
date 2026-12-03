import { api, type AttachmentDTO, type TaskAttachment } from "./api";
import { UploadTracker } from "./upload-tracker";

/**
 * Uploads into a task's attachments, one tracker per task, kept for the page's life: closing the
 * drawer doesn't stop an upload, and the file is still attached when it finishes (docs/suite/docs.md
 * §8). Reopening the task shows the uploads still running, and the failed ones until dismissed.
 */
const trackers = new Map<string, UploadTracker>();

/** The tracker for a task's uploads, by the task's id (which, unlike its ref, never changes). */
export function attachmentUploads(taskId: string): UploadTracker {
  let t = trackers.get(taskId);
  if (!t) trackers.set(taskId, (t = new UploadTracker()));
  return t;
}

/**
 * Uploads a file through the same flow as the doc editor (POST /api/uploads, then the PUT) and
 * attaches it to the task in one step. Rejects when either step fails; a failed upload also shows
 * in the tracker's list. `attach` is the API call; tests pass their own.
 */
export async function uploadAttachment(
  taskId: string,
  file: File,
  tracker: UploadTracker = attachmentUploads(taskId),
  attach: typeof api.attach = (input) => api.attach(input),
): Promise<AttachmentDTO> {
  const asset = await tracker.upload(file);
  return attach({ subject: `task://${taskId}`, target: asset.uri });
}

/** The attachment ids with the one at `from` moved to `to` (both indexes into `ids`). */
export function moveId(ids: readonly string[], from: number, to: number): string[] {
  const next = [...ids];
  if (from < 0 || from >= next.length || to < 0 || to >= next.length || from === to) return next;
  const [id] = next.splice(from, 1);
  next.splice(to, 0, id!);
  return next;
}

/** `list` in the order `ids` gives; attachments not named in it (added meanwhile) keep their place after them. */
export function inOrder<T extends { id: string }>(list: readonly T[], ids: readonly string[] | null): T[] {
  if (!ids) return [...list];
  const rank = new Map(ids.map((id, i) => [id, i]));
  return [...list].sort((a, b) => (rank.get(a.id) ?? ids.length) - (rank.get(b.id) ?? ids.length));
}

/** An image the browser can show as a thumbnail (scaled by the browser, decisions.md D36). */
export function thumbnailUrl(a: TaskAttachment): string | null {
  return !a.missing && a.content_url && a.media_type?.startsWith("image/") ? a.content_url : null;
}

/** The icon for an attachment without a thumbnail. */
export function attachmentIcon(a: TaskAttachment): string {
  if (a.missing) return "x";
  const type = a.media_type ?? "";
  if (type.startsWith("image/")) return "image";
  if (type.startsWith("video/")) return "video";
  if (a.kind === "asset" || a.kind === "file") return "clip";
  return "doc";
}

/** What an attachment is called: its title, else the last part of its link. */
export function attachmentName(a: TaskAttachment): string {
  return a.title ?? a.uri.replace(/^[a-z]+:\/\//, "");
}

/** The files a drag carries (not text or links dragged from the page). */
export function draggedFiles(dt: DataTransfer | null): boolean {
  return !!dt && [...dt.types].includes("Files");
}

/**
 * Uploads files dropped on or picked in the drawer and attaches each to the task as it finishes.
 * Runs outside React, so it carries on after the drawer closes; `onAttached` and `onError` are called
 * per file (a failed upload shows in the tracker's list too, so `onError` gets only attach failures).
 */
export function attachFiles(taskId: string, files: Iterable<File>, onAttached: () => void, onError: (message: string) => void): void {
  for (const file of files) {
    let uploaded = false;
    const tracker = attachmentUploads(taskId);
    uploadAttachment(taskId, file, tracker, (input) => {
      uploaded = true;
      return api.attach(input);
    }).then(onAttached, (e: { message?: string; hint?: string }) => {
      if (uploaded) onError(`${file.name}: ${e.hint ? `${e.message} ${e.hint}` : String(e.message ?? e)}`);
    });
  }
}
