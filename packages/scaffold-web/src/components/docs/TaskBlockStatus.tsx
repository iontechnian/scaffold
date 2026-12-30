import { useEffect, useState, useSyncExternalStore } from "react";
import { AuthRequired } from "../../api";
import { resolveTaskBlocks } from "../../task-block-cache";
import { subscribeTaskBlocks, taskBlockGeneration } from "../../task-block-refresh";
import { taskBlockSummary, type TaskBlockView } from "../../task-blocks";

/** How long typing in the block waits before its text is read. */
const DEBOUNCE_MS = 400;

/**
 * The one line under a tasks block while its YAML is being edited (docs.md §10.5, DOCS-21): "7 tasks",
 * "2 tasks, 1 missing", or the block's error with its hint, read from the text as typed (debounced)
 * and again on the live tick, through the same cache as the drawn lists.
 */
export function TaskBlockStatus({ source }: { source: string }) {
  const generation = useSyncExternalStore(subscribeTaskBlocks, taskBlockGeneration);
  const [view, setView] = useState<{ source: string; view: TaskBlockView } | null>(null);
  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      resolveTaskBlocks([source], generation).then(
        ([read]) => live && setView({ source, view: read! }),
        (e: unknown) => {
          if (live && e instanceof AuthRequired) throw e; // unhandled: App shows the sign-in screen
        },
      );
    }, DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [source, generation]);
  const stale = !view || view.source !== source;
  const problem = !!view?.view.problem;
  return (
    <div className={`task-block-status small ${problem ? "error" : "muted"}`} role="status" aria-live="polite">
      {view ? taskBlockSummary(view.view) : "Checking…"}
      {stale && view && <span className="muted"> (checking…)</span>}
    </div>
  );
}
