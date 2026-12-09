/** How far back a pass walks past the cursor, so PRs updated at its instant or while pages shift are seen again (github.md §6). */
export const CURSOR_OVERLAP_MS = 5 * 60_000;
/** How far back a repo's first pass walks, before it lists every open PR. */
export const FIRST_SYNC_WINDOW_MS = 30 * 24 * 60 * 60_000;
/** A repo synced less than this long ago is skipped by "sync now" and reported fresh. */
export const FRESH_MS = 30_000;
/** Open PRs are listed again while one updated within this long has pending checks; older pending ones (a check that never reports) don't count. */
export const PENDING_CHECKS_MS = 24 * 60 * 60_000;
/** How long a lease lasts; a pass renews it after every page, so only a process that died lets it run out. */
export const LEASE_MS = 10 * 60_000;

const at = (ms: number) => new Date(ms).toISOString();

/** Where a pass walks back to: the cursor minus the overlap, or 30 days back on a repo's first pass. */
export function walkSince(cursor: string | null, now: string): string {
  return cursor ? at(Date.parse(cursor) - CURSOR_OVERLAP_MS) : at(Date.parse(now) - FIRST_SYNC_WINDOW_MS);
}

/** The later of two ISO times (null counts as earliest). */
export function later(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return Date.parse(b) > Date.parse(a) ? b : a;
}

/** The earlier of two ISO times (null counts as latest). */
export function earlier(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return Date.parse(b) < Date.parse(a) ? b : a;
}

/** Whether `last` is less than `ms` before `now`. */
export function within(last: string | null, now: string, ms: number): boolean {
  return last !== null && Date.parse(now) - Date.parse(last) < ms;
}

/** `now` plus `ms`, as ISO text. */
export const plus = (now: string, ms: number) => at(Date.parse(now) + ms);
