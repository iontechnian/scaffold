import { api, type AttachmentDTO } from "../api";
import { uploadKey } from "../upload-files";
import { UploadTracker } from "../upload-tracker";

/**
 * Uploads into a task's attachments, one tracker per task, kept for the page's life: closing the
 * drawer doesn't stop an upload, and the file is still attached when it finishes (docs/suite/docs.md
 * §8, decisions.md D43). Reopening the task shows the uploads still running, and the failed ones
 * (upload or attach) until dismissed.
 */
const trackers = new Map<string, UploadTracker>();

/** The tracker for a task's uploads, by the task's id (which, unlike its ref, never changes). */
export function attachmentUploads(taskId: string): UploadTracker {
  let t = trackers.get(taskId);
  if (!t) trackers.set(taskId, (t = new UploadTracker()));
  return t;
}

const messageOf = (e: unknown) => {
  const err = e as { message?: string; hint?: string };
  return err.hint ? `${err.message} ${err.hint}` : String(err.message ?? e);
};

/**
 * Uploads a file through the same flow as the doc editor (POST /api/uploads, then the PUT) and
 * attaches it to the task in one step. Rejects when either step fails. Both failures are recorded in
 * the task's tracker, so they show in the upload list of whichever drawer is open on the task then
 * (or the next one opened), until dismissed. `attach` is the API call; tests pass their own.
 */
export async function uploadAttachment(
  taskId: string,
  file: File,
  tracker: UploadTracker = attachmentUploads(taskId),
  attach: typeof api.attach = (input) => api.attach(input),
): Promise<AttachmentDTO> {
  const key = uploadKey();
  const asset = await tracker.upload(file, key);
  try {
    return await attach({ subject: `task://${taskId}`, target: asset.uri });
  } catch (e) {
    tracker.fail(key, file.name, `Uploaded, but not attached: ${messageOf(e)}`);
    throw e;
  }
}

/**
 * Uploads files dropped on or picked in the drawer and attaches each to the task as it finishes.
 * Runs outside React, so it carries on after the drawer closes; `onAttached` is called per file that
 * was attached (to reread the task). Failures are in the tracker's list, not passed back, since the
 * drawer that started them may be gone.
 */
export function attachFiles(
  taskId: string,
  files: Iterable<File>,
  onAttached: () => void,
  tracker: UploadTracker = attachmentUploads(taskId),
  attach?: typeof api.attach,
): Promise<void> {
  const all = [...files].map((file) => uploadAttachment(taskId, file, tracker, attach).then(onAttached, () => undefined));
  return Promise.all(all).then(() => undefined);
}
