/**
 * The bookkeeping of `useSubjectAttachments`' reads, outside React so it is unit tested (SCAFF-14).
 * Attachments are kept with the subject they were read for, so a changed subject shows none (and its
 * reorder and detach can't send the old subject's ids) until its own read returns. A failing read is
 * reported once per subject, not again on each live tick, until a read of that subject succeeds.
 */
export interface LoadedAttachments<T> {
  subject: string;
  attachments: T[];
}

/** The attachments to show for `subject`: undefined (loading) when the ones held are another subject's. */
export function attachmentsFor<T>(loaded: LoadedAttachments<T> | undefined, subject: string): T[] | undefined {
  return loaded?.subject === subject ? loaded.attachments : undefined;
}

/** Which subject's read failure has been reported, so the banner shows once until it recovers. */
export class FailureReports {
  private reported: string | null = null;

  /** Whether a failed read of `subject` should be reported; true once until `succeeded(subject)`. */
  failed(subject: string): boolean {
    if (this.reported === subject) return false;
    this.reported = subject;
    return true;
  }

  /** A read of `subject` returned, so its next failure is reported again. */
  succeeded(subject: string): void {
    if (this.reported === subject) this.reported = null;
  }
}
