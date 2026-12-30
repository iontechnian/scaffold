import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { AuthRequired } from "../api";
import { EmbedBoundary } from "../components/docs/EmbedBoundary";
import { TaskListBlock } from "../components/docs/TaskListBlock";
import { resolveTaskBlocks } from "../task-block-cache";
import { subscribeTaskBlocks, taskBlockGeneration } from "../task-block-refresh";
import { TASKS_ATTR, type TaskBlockView } from "../task-blocks";

/** How long a changed block's text waits before it is read (typing in the editor's Reading view). */
const DEBOUNCE_MS = 300;

/** A drawn block: `el` belongs to the hook and moves into each new placeholder, so the list stays mounted when the html is replaced. */
interface Slot {
  key: string;
  el: HTMLDivElement;
  source: string;
}

function attach(host: HTMLElement, el: HTMLElement) {
  if (el.parentElement === host) return;
  for (const child of host.children) (child as HTMLElement).hidden = true;
  host.append(el);
}

/**
 * Draws the task lists a rendered markdown block holds (docs.md §10.5, DOCS-21): each
 * `<div data-tasks>` placeholder (task-block-markdown.ts) gets a `TaskListBlock`, portalled into it,
 * from the block's text resolved as the reader (`resolveTaskBlocks`, one request for the blocks not
 * yet read). They read again when the live tick moves or the window regains focus
 * (task-block-refresh.ts), and when a block's text changes, debounced. A list that throws falls back
 * to its source; a 401 is rethrown unhandled, which App turns into the sign-in screen.
 */
export function useTaskBlocks(container: RefObject<HTMLElement | null>, html: string): ReactNode {
  const generation = useSyncExternalStore(subscribeTaskBlocks, taskBlockGeneration);
  const slots = useRef(new Map<string, Slot>());
  const [shown, setShown] = useState<Slot[]>([]);
  const [views, setViews] = useState<ReadonlyMap<string, TaskBlockView>>(new Map());

  useLayoutEffect(() => {
    const seen = new Map<string, number>();
    const next = new Map<string, Slot>();
    for (const host of container.current?.querySelectorAll<HTMLElement>(`div[${TASKS_ATTR}]`) ?? []) {
      const source = host.getAttribute(TASKS_ATTR)!;
      const n = seen.get(source) ?? 0;
      seen.set(source, n + 1);
      const key = `${source} ${n}`;
      const slot = slots.current.get(key) ?? { key, el: document.createElement("div"), source };
      attach(host, slot.el);
      next.set(key, slot);
    }
    const changed = next.size !== slots.current.size || [...next.keys()].some((k) => !slots.current.has(k));
    slots.current = next;
    if (changed) setShown([...next.values()]);
  }, [container, html]);

  const sources = [...new Set(shown.map((s) => s.source))];
  const sourceKey = JSON.stringify(sources);
  useEffect(() => {
    if (!sources.length) return;
    let live = true;
    const unread = sources.some((s) => !views.has(s));
    const timer = setTimeout(
      () =>
        resolveTaskBlocks(sources, generation).then(
          (read) => live && setViews(new Map(sources.map((s, i) => [s, read[i]!]))),
          (e: unknown) => {
            if (live && e instanceof AuthRequired) throw e; // unhandled: App shows the sign-in screen
          },
        ),
      unread && views.size ? DEBOUNCE_MS : 0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [sourceKey, generation]);

  return shown.map((s) =>
    createPortal(
      <EmbedBoundary uri="" caption="" fallback={<pre className="task-block-source">{s.source}</pre>}>
        <TaskListBlock view={views.get(s.source) ?? null} source={s.source} />
      </EmbedBoundary>,
      s.el,
      s.key,
    ),
  );
}
