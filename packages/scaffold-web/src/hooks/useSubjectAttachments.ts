import { useEffect, useState } from "react";
import { api, type AttachmentDTO } from "../api";

/**
 * The attachments of a subject that has no detail read of its own to carry them (a milestone list,
 * decisions.md D60), from `GET /api/attachments`: read when the subject changes, on every live
 * `tick` (so ones agents attach show up) and on `reload`. `content_url`s come signed, like the task
 * drawer's. Undefined until the first read returns.
 */
export function useSubjectAttachments(subject: string, tick: number, onError: (message: string) => void) {
  const [attachments, setAttachments] = useState<AttachmentDTO[] | undefined>(undefined);
  const [reads, setReads] = useState(0);
  useEffect(() => {
    let live = true;
    api.attachments(subject).then(
      (list) => live && setAttachments(list),
      (e) => live && onError(e.hint ? `${e.message} ${e.hint}` : String(e.message ?? e)),
    );
    return () => {
      live = false;
    };
    // Not on onError: a caller passing a new function each render must not cause a reread.
  }, [subject, tick, reads]);
  return { attachments, reload: () => setReads((n) => n + 1) };
}
