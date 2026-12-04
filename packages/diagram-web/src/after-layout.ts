/** The browser's frame scheduling, passed in by tests. */
export interface Frames {
  request: (fn: () => void) => number;
  cancel: (id: number) => void;
}

const browserFrames = (): Frames | null =>
  typeof requestAnimationFrame === "function" ? { request: (fn) => requestAnimationFrame(fn), cancel: (id) => cancelAnimationFrame(id) } : null;

/**
 * Runs `fn` once the browser has laid out the current commit and React Flow has its new size: two
 * animation frames on. A commit that opens the inspector narrows the stage, but React Flow learns
 * the stage's width from its ResizeObserver, which reports after the next frame's layout; centring
 * before that centres in the old, wider stage (DIAG-10). Returns a cancel. Without frames (no
 * browser), runs `fn` at once.
 */
export function afterLayout(fn: () => void, frames: Frames | null = browserFrames()): () => void {
  if (!frames) {
    fn();
    return () => {};
  }
  let id = frames.request(() => {
    id = frames.request(fn);
  });
  return () => frames.cancel(id);
}
