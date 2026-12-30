import { api, AuthRequired } from "./api";
import { failureMessage } from "./api-failure";
import { taskBlockView, type TaskBlockView } from "./task-blocks";

interface Entry {
  generation: number;
  view: Promise<TaskBlockView>;
}

const cache = new Map<string, Entry>();
/** The most entries kept: the blocks on screen, plus the drafts typed on the way. */
const MAX_ENTRIES = 200;

type Resolve = typeof api.resolveBlocks;

/**
 * Each tasks block's view, by its fence text, resolved as the reader in one request for every source
 * not read at this `generation` (task-block-refresh.ts): a block whose text and generation are
 * unchanged isn't read again, however often the page re-renders. A failed request becomes each
 * block's problem, not kept; a 401 rejects, for the sign-in screen.
 */
export function resolveTaskBlocks(sources: string[], generation: number, resolve: Resolve = api.resolveBlocks): Promise<TaskBlockView[]> {
  const todo = [...new Set(sources)].filter((s) => cache.get(s)?.generation !== generation);
  if (todo.length) {
    const batch = resolve(todo.map((source) => ({ kind: "tasks", source }))).then((r) => r.blocks);
    todo.forEach((source, i) => {
      const entry: Entry = {
        generation,
        view: batch.then(
          (blocks) => (blocks[i] ? taskBlockView(blocks[i]!) : { tasks: [], missing: [], problem: { message: "The server didn't answer for this block." } }),
          (e: unknown) => {
            if (cache.get(source) === entry) cache.delete(source);
            if (e instanceof AuthRequired) throw e;
            return { tasks: [], missing: [], problem: { message: `Couldn't load these tasks: ${failureMessage(e)}` } };
          },
        ),
      };
      cache.delete(source);
      cache.set(source, entry);
    });
    while (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value!);
  }
  return Promise.all(sources.map((s) => cache.get(s)!.view));
}

/** For tests. */
export function clearTaskBlockCache(): void {
  cache.clear();
}
