import type { DocPage } from "./api/types";

/** A doc read stays fresh this long, so re-rendering a comment list doesn't read every embed again. */
const FRESH_MS = 15_000;

interface Entry {
  page: Promise<DocPage | null>;
  at: number;
  /** The doc's id once the read has resolved, so a save can forget it. */
  id?: string;
}

const cache = new Map<string, Entry>();

/**
 * The doc an embedded link names, read with `load` unless a read of it is still fresh (DIAG-8).
 * Stale entries are dropped on every call, and a failed read isn't kept; a rejection (a 401)
 * passes through to the caller.
 */
export function cachedEmbedDoc(uri: string, load: () => Promise<DocPage | null>): Promise<DocPage | null> {
  const now = Date.now();
  for (const [key, entry] of cache) if (now - entry.at >= FRESH_MS) cache.delete(key);
  const hit = cache.get(uri);
  if (hit) return hit.page;
  const entry: Entry = { page: Promise.resolve(null), at: now };
  entry.page = load().then(
    (page) => {
      if (page) entry.id = page.id;
      else if (cache.get(uri) === entry) cache.delete(uri);
      return page;
    },
    (e: unknown) => {
      if (cache.get(uri) === entry) cache.delete(uri);
      throw e;
    },
  );
  cache.set(uri, entry);
  return entry.page;
}

/** Forgets the reads of a doc the app has just changed, and reads still in flight, so embeds of it are read again. */
export function forgetEmbedDoc(id: string): void {
  for (const [key, entry] of cache) if (entry.id === undefined || entry.id === id) cache.delete(key);
}
