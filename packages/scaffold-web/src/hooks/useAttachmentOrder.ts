import { useEffect, useMemo, useSyncExternalStore } from "react";
import { api, type TaskAttachment } from "../api";
import { AttachmentReorder } from "../task-attachments/attachment-reorder";

/**
 * A task's attachments in the order to show, and `move` to reorder them (AttachmentReorder: the
 * moved order shows until its own save settles, and a save the server refused because the set
 * changed is retried on a fresh read). `list` is the task's as last read; each new read is passed on.
 */
export function useAttachmentOrder(subject: string, list: readonly TaskAttachment[]) {
  const reorder = useMemo(
    () =>
      new AttachmentReorder(
        (order) => api.reorderAttachments({ subject, order }),
        async () => (await api.attachments(subject)).map((a) => a.id),
      ),
    [subject],
  );
  useSyncExternalStore(reorder.subscribe, () => reorder.ids);
  useEffect(() => reorder.reread(), [reorder, list]);
  const shown = reorder.shown(list);
  return { shown, move: (id: string, target: string) => reorder.move(shown.map((a) => a.id), id, target) };
}
