import type { DocPage } from "../../../api";

/** An edit in progress: the text so far and the version of the doc it started from. */
export interface Draft {
  title: string;
  content: string;
  /** The doc as it was read when editing began (or when the person loaded a newer version). */
  base: DocPage;
}

/**
 * Edits in progress by doc id, kept while the app is open: going to a task or another page and back
 * reopens the editor with the text as it was, still saving against the version it started from.
 * (Reloading the browser tab warns instead, see DocEditor.)
 */
const drafts = new Map<string, Draft>();

export const draftFor = (id: string) => drafts.get(id);
export const keepDraft = (draft: Draft) => void drafts.set(draft.base.id, draft);
export const dropDraft = (id: string) => void drafts.delete(id);

/** Whether a draft differs from what it started from. */
export const isDirty = (d: Draft) => d.title !== d.base.title || d.content !== (d.base.content ?? "");
