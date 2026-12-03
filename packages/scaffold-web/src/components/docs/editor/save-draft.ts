import type { UpdateDocInput } from "@scaffold/docs-core";
import { ApiError, type DocPage } from "../../../api";
import { dropDraft, isDirty, type Draft, type DraftSession } from "./drafts";
import { stripPlaceholders } from "./markdown-insert";

/** The two calls a save makes (`api.updateDoc` and `api.doc`); tests pass their own. */
export interface SaveApi {
  updateDoc: (id: string, patch: Omit<UpdateDocInput, "doc">) => Promise<DocPage>;
  doc: (id: string) => Promise<DocPage>;
}

export type SaveOutcome =
  /** Nothing to save. */
  | { kind: "unchanged" }
  /** Not sent, and why (the Save button is disabled for the same reasons). */
  | { kind: "blocked"; reason: string }
  /**
   * Saved: the doc as it is now. `closed` when the text is what was sent, so the draft is dropped;
   * otherwise the person typed during the save, and the draft stays open on the saved version.
   */
  | { kind: "saved"; doc: DocPage; closed: boolean }
  /** Refused because someone else saved first: the doc as it is now. */
  | { kind: "conflict"; latest: DocPage };

/** Why the draft can't be saved now, or null. `refused` is a conflict the person hasn't resolved yet. */
export function saveBlocker(session: DraftSession, refused: boolean): string | null {
  if (session.snapshot.saving) return "A save is already running.";
  if (session.uploads.busy) return "Wait for the uploads to finish.";
  if (refused) return "Load their version first: saving over it would be refused again.";
  if (!session.draft.title.trim()) return "The page needs a title.";
  return null;
}

/** The PATCH for a draft: the version it started from, the title if it changed (trimmed) and the content if it changed, without leftover upload placeholders. */
export function draftPatch({ title, content, base }: Draft): Omit<UpdateDocInput, "doc"> {
  const text = stripPlaceholders(content);
  return { expected_version: base.version, ...(title.trim() !== base.title && { title: title.trim() }), ...(text !== (base.content ?? "") && { content: text }) };
}

/**
 * Saves a draft against the version it started from. The doc the PATCH returns becomes the draft's
 * base at once (its content is the text sent, since a long page comes back without it), so nothing
 * depends on a second read succeeding. Text typed while the save ran stays in the draft, now based
 * on the saved version. Throws what the API threw, except a conflict, which rereads the doc.
 */
export async function saveDraft(session: DraftSession, api: SaveApi, refused = false): Promise<SaveOutcome> {
  const blocked = saveBlocker(session, refused);
  if (blocked) return { kind: "blocked", reason: blocked };
  const sent = session.draft;
  if (!isDirty(sent)) return { kind: "unchanged" };
  const patch = draftPatch(sent);
  session.setSaving(true);
  try {
    const saved = await api.updateDoc(sent.base.id, patch);
    const doc: DocPage = { ...saved, content: saved.content ?? patch.content ?? sent.base.content ?? "" };
    const now = session.draft;
    const closed = now.title === sent.title && now.content === sent.content;
    session.update((d) => ({ ...d, base: doc }));
    if (closed) dropDraft(doc.id);
    return { kind: "saved", doc, closed };
  } catch (e) {
    if (e instanceof ApiError && e.code === "CONFLICT") return { kind: "conflict", latest: await api.doc(sent.base.id) };
    throw e;
  } finally {
    session.setSaving(false);
  }
}
