import { useEffect, useRef, useState } from "react";
import { api, type AttachmentDTO } from "../api";
import {
  afterFailure,
  attachmentsFailed,
  attachmentsFor,
  FailureReports,
  type LoadedAttachments,
} from "../task-attachments/subject-attachment-reads";

/**
 * The attachments of a subject that has no detail read of its own to carry them (a milestone list,
 * decisions.md D61), from `GET /api/attachments`: read when the subject changes, on every live
 * `tick` (so ones agents attach show up) and on `reload`. `content_url`s come signed, like the task
 * drawer's. `attachments` is undefined until the subject's first read returns, also after the
 * subject changes, so the old subject's are never shown or reordered (SCAFF-14); `failed` says the
 * subject's reads have failed and none returned. A failing tick read is reported once until a read
 * succeeds or the subject changes; a failing `reload` (after the user's own change) always is.
 */
export function useSubjectAttachments(subject: string, tick: number, onError: (message: string) => void) {
  const [loaded, setLoaded] = useState<LoadedAttachments<AttachmentDTO> | undefined>(undefined);
  const [reads, setReads] = useState(0);
  const failures = useRef(new FailureReports());
  const lastReads = useRef(reads);
  // A reload not yet settled: it stays the user's until a read settles, even if a tick replaces it.
  const userPending = useRef(false);
  useEffect(() => {
    let live = true;
    if (reads !== lastReads.current) (lastReads.current = reads), (userPending.current = true);
    failures.current.started(subject);
    api.attachments(subject).then(
      (attachments) => {
        if (!live) return;
        userPending.current = false;
        failures.current.succeeded();
        setLoaded({ subject, attachments });
      },
      (e) => {
        if (!live) return;
        const userStarted = userPending.current;
        userPending.current = false;
        setLoaded((held) => afterFailure(held, subject));
        if (failures.current.failed(userStarted)) onError(e.hint ? `${e.message} ${e.hint}` : String(e.message ?? e));
      },
    );
    return () => {
      live = false;
    };
    // Not on onError: a caller passing a new function each render must not cause a reread.
  }, [subject, tick, reads]);
  return {
    attachments: attachmentsFor(loaded, subject),
    failed: attachmentsFailed(loaded, subject),
    reload: () => setReads((n) => n + 1),
  };
}
