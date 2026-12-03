/**
 * A playbook editor's draft (TASKER-22): the text in the textarea and `base`, the stored text it
 * started from. When the stored text changes (a save, reset or restore, here or by someone else, or a
 * live refresh), an untouched draft follows it, and so does one that already matches it (our own
 * save); a draft with other edits is kept, and `stale` tells the editor to say the stored text moved.
 */
export interface PlaybookDraft {
  text: string;
  base: string;
}

const same = (a: string, b: string) => a.trim() === b.trim();

export const draftFrom = (stored: string): PlaybookDraft => ({ text: stored, base: stored });

export function followStored(draft: PlaybookDraft, stored: string): PlaybookDraft {
  return same(draft.text, draft.base) || same(draft.text, stored) ? draftFrom(stored) : draft;
}

export const isDirty = (draft: PlaybookDraft, stored: string) => !same(draft.text, stored);

/** The draft has edits and the stored text is no longer the one it started from. */
export const isStale = (draft: PlaybookDraft, stored: string) => isDirty(draft, stored) && draft.base !== stored;
