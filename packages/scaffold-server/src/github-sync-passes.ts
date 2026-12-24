// Sync-now passes in flight (GH-7, docs/suite/github.md §6): `POST /api/github/sync` runs its pass
// through here, so shutdown can stop it between pages and wait for it to release its lease before the
// database closes (index.ts), as the poller's own pass does. The PR automation runs that sync now and
// the drawer's link and unlink routes start are tracked here too (GH-8), and so is `POST
// /api/github/backfill` (PLAT-20), so shutdown waits for them.

/** The running passes and the signal that stops them. */
export class SyncPasses {
  private readonly stopping = new AbortController();
  private readonly running = new Set<Promise<unknown>>();

  /** Runs one pass with the server's stop signal, tracked until it ends. */
  run<T>(pass: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const p = pass(this.stopping.signal);
    const tracked = p.catch(() => undefined);
    this.running.add(tracked);
    void tracked.finally(() => this.running.delete(tracked));
    return p;
  }

  /** Stops every running pass (they end at their next page) and waits for them. */
  async stop(): Promise<void> {
    this.stopping.abort();
    await Promise.all([...this.running]);
  }
}

/** The server's one set of sync-now passes. */
export const syncPasses = new SyncPasses();
