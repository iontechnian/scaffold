/**
 * When task-list blocks read their tasks again (docs.md §10.5, DOCS-21): a counter that moves with
 * the app's live tick (`useLiveTick` bumps it whenever the activity log moves, agents' changes
 * included) and when the window regains focus, as other Tasker views refresh. Outside React, so the
 * live editor's widgets, each its own React root, follow it too. Nothing polls per block.
 */
let generation = 0;
const listeners = new Set<() => void>();
let onFocus: (() => void) | null = null;

/** Tells every drawn block to read its tasks again. */
export function refreshTaskBlocks(): void {
  generation++;
  for (const l of listeners) l();
}

export const taskBlockGeneration = () => generation;

/** For `useSyncExternalStore`; listens for the window's focus while anything is subscribed. */
export function subscribeTaskBlocks(listener: () => void): () => void {
  listeners.add(listener);
  if (!onFocus && typeof window !== "undefined") {
    onFocus = refreshTaskBlocks;
    window.addEventListener("focus", onFocus);
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size && onFocus) {
      window.removeEventListener("focus", onFocus);
      onFocus = null;
    }
  };
}
