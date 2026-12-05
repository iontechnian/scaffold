import { useEffect, useRef, useState } from "react";
import { api, type AttachmentDTO } from "../api";
import { attachmentsFor, FailureReports, type LoadedAttachments } from "../task-attachments/subject-attachment-reads";

/**
 * The attachments of a subject that has no detail read of its own to carry them (a milestone list,
 * decisions.md D61), from `GET /api/attachments`: read when the subject changes, on every live
 * `tick` (so ones agents attach show up) and on `reload`. `content_url`s come signed, like the task
 * drawer's. Undefined until the subject's first read returns, also after the subject changes, so the
 * old subject's attachments are never shown or reordered (SCAFF-14). A failing read is reported once,
 * not on every tick, until a read succeeds again.
 */
export function useSubjectAttachments(subject: string, tick: number, onError: (message: string) => void) {
  const [loaded, setLoaded] = useState<LoadedAttachments<AttachmentDTO> | undefined>(undefined);
  const [reads, setReads] = useState(0);
  const failures = useRef(new FailureReports());
  useEffect(() => {
    let live = true;
    api.attachments(subject).then(
      (attachments) => {
        if (!live) return;
        failures.current.succeeded(subject);
        setLoaded({ subject, attachments });
      },
      (e) => {
        if (live && failures.current.failed(subject)) onError(e.hint ? `${e.message} ${e.hint}` : String(e.message ?? e));
      },
    );
    return () => {
      live = false;
    };
    // Not on onError: a caller passing a new function each render must not cause a reread.
  }, [subject, tick, reads]);
  return { attachments: attachmentsFor(loaded, subject), reload: () => setReads((n) => n + 1) };
}
