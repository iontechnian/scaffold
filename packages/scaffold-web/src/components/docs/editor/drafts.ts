import type { AssetDTO, DocPage } from "../../../api";
import { uploadKey } from "../../../upload-files";
import { UploadTracker } from "../../../upload-tracker";
import { assetMarkdown, insertAt, placeholder, replacePlaceholder } from "./markdown-insert";

/** An edit in progress: the text so far and the version of the doc it started from. */
export interface Draft {
  title: string;
  content: string;
  /** The doc as it was read when editing began (or when the person loaded a newer version, or saved). */
  base: DocPage;
}

/** What the editor shows of a draft: its text and whether a save is running. */
export interface DraftState {
  draft: Draft;
  saving: boolean;
}

/**
 * One doc's edit in progress, kept outside React while the app is open: going to a task or another
 * page and back reopens the editor with the text as it was, still saving against the version it
 * started from (reloading the browser tab warns instead, see DocEditor). The draft's uploads live
 * here too, so an upload that finishes after the editor was left still turns its placeholder into
 * the asset's markdown in the kept text, and Save stays blocked until it has.
 */
export class DraftSession {
  private state: DraftState;
  private listeners = new Set<() => void>();

  constructor(
    base: DocPage,
    readonly uploads: UploadTracker = new UploadTracker(),
  ) {
    this.state = { draft: { title: base.title, content: base.content ?? "", base }, saving: false };
  }

  /** The current state; a new object on every change (for useSyncExternalStore). */
  get snapshot(): DraftState {
    return this.state;
  }

  get draft(): Draft {
    return this.state.draft;
  }

  /** Takes an updater, since an upload finishing rewrites text the person may have changed meanwhile. */
  update(change: (d: Draft) => Draft): void {
    this.set({ ...this.state, draft: change(this.state.draft) });
  }

  setSaving(saving: boolean): void {
    if (saving !== this.state.saving) this.set({ ...this.state, saving });
  }

  /**
   * Puts a placeholder per file in place of the content's `start..end` and uploads the files; each
   * placeholder becomes the asset's markdown when its upload is done, or goes away if it fails (the
   * tracker's list says why). Returns the cursor after the placeholders and a promise per file, for
   * the caller to react to (e.g. sign-in when the request needed it); this session handles the text
   * whether or not anyone still listens.
   */
  addFiles(files: File[], start: number, end: number): { cursor: number; uploads: Promise<AssetDTO>[] } {
    const items = files.map((file) => ({ file, key: uploadKey() }));
    let cursor = start;
    this.update((d) => {
      const r = insertAt(d.content, start, end, items.map((i) => placeholder(i.key, i.file.name)).join("\n"));
      cursor = r.cursor;
      return { ...d, content: r.text };
    });
    const uploads = items.map(({ file, key }) => {
      const sent = this.uploads.upload(file, key);
      sent.then(
        (asset) => this.update((d) => ({ ...d, content: replacePlaceholder(d.content, key, assetMarkdown(file.name, asset.uri, asset.media_type)) })),
        () => this.update((d) => ({ ...d, content: replacePlaceholder(d.content, key, "") })),
      );
      return sent;
    });
    return { cursor, uploads };
  }

  /** For useSyncExternalStore: calls `listener` on every change, returns the unsubscribe. */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  private set(state: DraftState) {
    this.state = state;
    for (const l of this.listeners) l();
  }
}

const sessions = new Map<string, DraftSession>();

/** The kept draft for a doc id, if there is one. */
export const draftFor = (id: string) => sessions.get(id);

/** The kept draft for this doc, or a new one starting from it. */
export function openDraft(doc: DocPage): DraftSession {
  let session = sessions.get(doc.id);
  if (!session) sessions.set(doc.id, (session = new DraftSession(doc)));
  return session;
}

/** Forgets a doc's draft (saved or discarded). Uploads still running finish into the dropped session, unseen. */
export const dropDraft = (id: string) => void sessions.delete(id);

/** Whether a draft differs from what it started from. A title is compared trimmed, as it's saved. */
export const isDirty = (d: Draft) => d.title.trim() !== d.base.title || d.content !== (d.base.content ?? "");

/** Whether the editor should reopen for a kept draft: there is text to save, or uploads to finish into it. */
export const hasWork = (s: DraftSession | undefined) => !!s && (isDirty(s.draft) || s.uploads.busy);
