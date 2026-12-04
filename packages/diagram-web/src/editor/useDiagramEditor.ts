import type { DiagramOp } from "@scaffold/diagram-core";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DiagramSaver } from "../env.js";
import * as S from "./editor-state.js";

/** How long the editor waits after the last edit before it sends the batched ops. */
export const SAVE_DELAY_MS = 700;

/** What the editor offers the canvas, the toolbar and the inspector. */
export interface DiagramEditing {
  state: S.EditorState;
  /** Applies ops locally (one undo step) and schedules a save. */
  edit(ops: readonly DiagramOp[]): void;
  undo(): void;
  redo(): void;
  /** After a conflict: drop the local changes and take the latest diagram. */
  discard(): void;
}

/**
 * The diagram editor's state and saving (diagram.md §6, Saving): edits apply at once to the local
 * document; their ops are sent together after a short idle delay through `saver.save`, against the
 * version last confirmed. On CONFLICT the latest diagram is read, the ops are replayed on it and
 * sent again; only ops that no longer apply leave a conflict to settle. `latest` is the diagram as
 * the app last read it (it re-reads on its live tick), so other people's and agents' edits arrive
 * on the next poll without touching the person's unsaved work.
 */
export function useDiagramEditor(latest: S.Stored, saver: DiagramSaver): DiagramEditing {
  const [state, setState] = useState(() => S.initialState(latest));
  const ref = useRef(state);
  ref.current = state;
  const update = useCallback((f: (s: S.EditorState) => S.EditorState) => {
    ref.current = f(ref.current);
    setState(ref.current);
  }, []);
  const saving = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saverRef = useRef(saver);
  saverRef.current = saver;

  const flush = useCallback(async () => {
    timer.current = null;
    if (saving.current || !S.dirty(ref.current)) return;
    saving.current = true;
    try {
      for (let attempt = 0; attempt < 3 && S.dirty(ref.current); attempt++) {
        update(S.startSave);
        const { inflight, server } = ref.current;
        const result = await saverRef.current.save(inflight, server.version).then(
          (r) => ({ ok: true as const, r }),
          (e: unknown) => ({ ok: false as const, e }),
        );
        if (result.ok) {
          update((s) => S.saved(s, result.r));
          continue;
        }
        if (!saverRef.current.isConflict(result.e)) {
          update((s) => S.saveFailed(s, saverRef.current.describeError(result.e)));
          break;
        }
        const fresh = await saverRef.current.load();
        update((s) => S.conflicted(s, fresh));
      }
    } catch (e) {
      update((s) => S.saveFailed(s, saverRef.current.describeError(e)));
    } finally {
      saving.current = false;
    }
    if (S.dirty(ref.current)) schedule();
  }, []);

  const schedule = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
  }, [flush]);

  // A newer version from the app's poll: rebase the unsaved ops onto it.
  useEffect(() => {
    if (!saving.current) update((s) => S.remote(s, latest));
  }, [latest.version]);

  // Send what is left when the editor closes.
  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
        void flush();
      }
    },
    [],
  );

  const act = (f: (s: S.EditorState) => S.EditorState) => {
    update(f);
    if (S.dirty(ref.current)) schedule();
  };
  return {
    state,
    edit: (ops) => act((s) => S.edit(s, ops)),
    undo: () => act(S.undo),
    redo: () => act(S.redo),
    discard: () => {
      void saverRef.current.load().then((fresh) => update((s) => S.discard(s, fresh)));
    },
  };
}
