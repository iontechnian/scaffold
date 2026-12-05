/**
 * The bookkeeping of `useSubjectAttachments`' reads, outside React so it is unit tested (SCAFF-14).
 * Attachments are kept with the subject they were read for, so a changed subject shows none (and its
 * reorder and detach can't send the old subject's ids) until its own read returns. A subject whose
 * reads have only failed is marked so, so the panel says they couldn't be loaded rather than that
 * there are none. A failing live-tick read is reported once, not on every tick, until a read
 * succeeds or the subject changes; a failing read the user started (a reload after their own
 * change) is always reported.
 */
export interface LoadedAttachments<T> {
  subject: string;
  /** Undefined when every read of `subject` so far has failed. */
  attachments?: T[];
}

/** The attachments to show for `subject`: undefined when the ones held are another subject's, or none were read. */
export function attachmentsFor<T>(loaded: LoadedAttachments<T> | undefined, subject: string): T[] | undefined {
  return loaded?.subject === subject ? loaded.attachments : undefined;
}

/** Whether `subject`'s attachments couldn't be read: its reads have failed and none succeeded. */
export function attachmentsFailed<T>(loaded: LoadedAttachments<T> | undefined, subject: string): boolean {
  return loaded?.subject === subject && !loaded.attachments;
}

/** What to hold after a read of `subject` failed: the attachments it last read, if any, else the failure. */
export function afterFailure<T>(loaded: LoadedAttachments<T> | undefined, subject: string): LoadedAttachments<T> {
  return loaded?.subject === subject ? loaded : { subject };
}

/** Which subject's failing tick read has been reported, so the banner shows once until it recovers. */
export class FailureReports {
  private subject: string | null = null;
  private reported = false;

  /** A read of `subject` starts; a changed subject's first failure is reported. */
  started(subject: string): void {
    if (subject !== this.subject) (this.subject = subject), (this.reported = false);
  }

  /** Whether a failed read should be reported: always when the user started it, else once until a success. */
  failed(userStarted: boolean): boolean {
    if (this.reported && !userStarted) return false;
    this.reported = true;
    return true;
  }

  /** A read returned, so the next failure is reported again. */
  succeeded(): void {
    this.reported = false;
  }
}
